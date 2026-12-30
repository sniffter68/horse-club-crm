import { Body, Controller, Get, Param, ParseIntPipe, Post, Put, UseGuards } from '@nestjs/common';
import { Role } from '@prisma/client';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { WebsiteService } from './website.service';

@Controller('website')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class WebsiteController {
  constructor(private readonly website:WebsiteService) {}
  @Get() admin(){return this.website.admin();}
  @Put('draft') draft(@Body() body:Record<string,unknown>,@CurrentUser() user:AuthUser) {return this.website.saveDraft(body?.revision,body?.content,user.id);}
  @Post('publish') publish(@Body() body:Record<string,unknown>,@CurrentUser() user:AuthUser) {return this.website.publish(body?.revision,user.id);}
  @Get('versions/:version') version(@Param('version',ParseIntPipe) version:number){return this.website.version(version);}
  @Post('versions/:version/restore') restore(@Param('version',ParseIntPipe) version:number,@Body() body:Record<string,unknown>,@CurrentUser() user:AuthUser){return this.website.restore(version,body?.revision,user.id);}
  @Post('media') addMedia(@Body() body:unknown){return this.website.addMedia(body);}
}
