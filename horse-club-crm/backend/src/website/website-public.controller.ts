import { Controller, Get, Header, ServiceUnavailableException } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { WebsiteService } from './website.service';
import { renderWebsiteHead } from './website-seo';

@Controller('public/site')
export class WebsitePublicController {
  constructor(private readonly website:WebsiteService) {}
  @Get() @Header('Cache-Control','no-store') content(){return this.website.published();}
  @Get('html') @Header('Content-Type','text/html; charset=utf-8') @Header('Cache-Control','no-cache')
  async html():Promise<string> {
    const indexFile=process.env.PUBLIC_LANDING_INDEX_FILE;
    if(!indexFile) throw new ServiceUnavailableException('Шаблон сайта недоступен');
    const template=await readFile(indexFile,'utf8').catch(()=>{throw new ServiceUnavailableException('Шаблон сайта недоступен');});
    const {content}=await this.website.published();
    return renderWebsiteHead(template,content,process.env.PUBLIC_LANDING_URL || 'https://club.horseclub68.ru');
  }
}
