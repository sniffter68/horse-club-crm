import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { WebsiteController } from './website.controller';
import { WebsitePublicController } from './website-public.controller';
import { WebsiteService } from './website.service';

@Module({ imports:[PrismaModule], controllers:[WebsiteController,WebsitePublicController], providers:[WebsiteService] })
export class WebsiteModule {}
