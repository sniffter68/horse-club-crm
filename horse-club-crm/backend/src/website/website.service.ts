import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { stat } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { PrismaService } from '../prisma/prisma.service';
import { uploadsDirectory } from '../upload/upload.storage';
import { DEFAULT_SITE, SITE_BUILTIN_IMAGES, SITE_FIELDS, SITE_GROUPS, SITE_SECTIONS, type SiteContent } from './site-definition';
import { siteImageUrls, uploadPattern, validateSiteContent } from './website.validation';

const conflict = () => new ConflictException('Черновик изменён в другой вкладке. Обновите редактор, чтобы не потерять изменения.');
const snapshot = (content:SiteContent) => content as unknown as Prisma.InputJsonValue;
const checkRevision = (revision:unknown): number => {
  if(typeof revision!=='number'||!Number.isSafeInteger(revision)||revision<1) throw new BadRequestException('Укажите актуальную версию черновика');
  return revision;
};
@Injectable()
export class WebsiteService {
  constructor(private readonly prisma:PrismaService) {}

  async published() {
    const state=await this.prisma.websiteDraft.findUnique({where:{id:1},select:{publishedVersion:true}});
    if(!state) return {version:0,content:DEFAULT_SITE};
    const published=await this.prisma.websiteVersion.findUniqueOrThrow({where:{version:state.publishedVersion},select:{version:true,content:true}});
    return {version:published.version,content:validateSiteContent(published.content)};
  }

  private async initial() {
    // Migration seeds both rows; this also supports an explicitly empty test database.
    return this.prisma.$transaction(async tx => {
      await tx.websiteVersion.upsert({where:{version:1},create:{version:1,content:snapshot(DEFAULT_SITE)},update:{}});
      return tx.websiteDraft.upsert({where:{id:1},create:{id:1,content:snapshot(DEFAULT_SITE),publishedVersion:1},update:{}});
    });
  }

  async admin() {
    const draft=await this.prisma.websiteDraft.findUnique({where:{id:1}}) ?? await this.initial();
    const [published,versions,media]=await Promise.all([
      this.prisma.websiteVersion.findUniqueOrThrow({where:{version:draft.publishedVersion},select:{version:true,content:true,publishedAt:true}}),
      this.prisma.websiteVersion.findMany({orderBy:{version:'desc'},take:100,select:{version:true,publishedAt:true,authorId:true}}),
      this.prisma.websiteMedia.findMany({orderBy:{createdAt:'desc'},take:500,select:{url:true,label:true,createdAt:true}}),
    ]);
    return {draft:{revision:draft.revision,content:validateSiteContent(draft.content),updatedAt:draft.updatedAt},published:{...published,content:validateSiteContent(published.content)},versions,media:[...SITE_BUILTIN_IMAGES.map(url=>({url,label:basename(url),builtin:true})),...media],
      schema:{sections:SITE_SECTIONS,groups:SITE_GROUPS,fields:SITE_FIELDS}};
  }

  private async checkImages(content:SiteContent) {
    for (const url of siteImageUrls(content)) {
      if(uploadPattern.test(url)) {
        const exists=await stat(resolve(uploadsDirectory,basename(url))).then(s=>s.isFile()).catch(()=>false);
        if(!exists) throw new BadRequestException('Изображение недоступно: '+basename(url));
      }
    }
  }

  async saveDraft(revision:unknown, content:unknown, userId:string) {
    const version=checkRevision(revision);
    const valid=validateSiteContent(content);
    await this.checkImages(valid);
    return this.prisma.$transaction(async tx=>{
      const changed=await tx.websiteDraft.updateMany({where:{id:1,revision:version},data:{revision:{increment:1},content:snapshot(valid),updatedById:userId}});
      if(changed.count!==1) throw conflict();
      const draft=await tx.websiteDraft.findUniqueOrThrow({where:{id:1}});
      return {revision:draft.revision,content:validateSiteContent(draft.content),updatedAt:draft.updatedAt};
    });
  }

  async publish(revision:unknown,userId:string) {
    const expected=checkRevision(revision);
    return this.prisma.$transaction(async tx=>{
      const draft=await tx.websiteDraft.findUniqueOrThrow({where:{id:1}});
      if(draft.revision!==expected) throw conflict();
      const valid=validateSiteContent(draft.content);
      await this.checkImages(valid);
      const current=await tx.websiteVersion.findUniqueOrThrow({where:{version:draft.publishedVersion},select:{content:true}});
      if(JSON.stringify(validateSiteContent(current.content))===JSON.stringify(valid)) throw new BadRequestException('Нет изменений для публикации');
      const next=draft.publishedVersion+1;
      const changed=await tx.websiteDraft.updateMany({where:{id:1,revision:expected},data:{revision:{increment:1},publishedVersion:next,updatedById:userId}});
      if(changed.count!==1) throw conflict();
      const published=await tx.websiteVersion.create({data:{version:next,content:snapshot(valid),authorId:userId},select:{version:true,content:true,publishedAt:true}});
      return {published,revision:expected+1};
    });
  }

  async version(version:number) {
    const row=await this.prisma.websiteVersion.findUnique({where:{version},select:{version:true,content:true,publishedAt:true}});
    if(!row) throw new NotFoundException('Версия сайта не найдена');
    return {...row,content:validateSiteContent(row.content)};
  }

  async restore(version:number,revision:unknown,userId:string) {
    const old=await this.version(version);
    return this.saveDraft(revision,old.content,userId);
  }

  async addMedia(input:unknown) {
    if(!input||typeof input!=='object'||Array.isArray(input)) throw new BadRequestException('Неверные данные изображения');
    const {url,label}=input as Record<string,unknown>;
    if(typeof url!=='string'||!uploadPattern.test(url)||typeof label!=='string'||!label.trim()||label.length>160) throw new BadRequestException('Выберите загруженное изображение и укажите название');
    if(!await stat(resolve(uploadsDirectory,basename(url))).then(s=>s.isFile()).catch(()=>false)) throw new BadRequestException('Изображение не найдено');
    return this.prisma.websiteMedia.upsert({where:{url},create:{url,label:label.trim()},update:{label:label.trim()},select:{url:true,label:true,createdAt:true}});
  }
}
