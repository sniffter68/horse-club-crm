const assert = require('node:assert/strict');
const { test } = require('node:test');
require('reflect-metadata');
const { Test } = require('@nestjs/testing');
const request = require('supertest');
const fs=require('node:fs');
const { DEFAULT_SITE, SITE_FIELDS }=require('../dist/website/site-definition');
const { validateSiteContent }=require('../dist/website/website.validation');
const { renderWebsiteHead }=require('../dist/website/website-seo');
const { WebsiteModule }=require('../dist/website/website.module');
const { WebsiteService }=require('../dist/website/website.service');
const { AUTH_OPTIONS }=require('../dist/auth/auth.config');
const { sign }=require('jsonwebtoken');
const { PrismaService }=require('../dist/prisma/prisma.service');

test('website initial seed matches all fields and protects required sections and input boundaries',()=>{
  const valid=validateSiteContent(DEFAULT_SITE);
  assert.deepEqual(valid,DEFAULT_SITE);
  assert.equal(SITE_FIELDS.length,85);
  for(const mutate of [
    c=>{c.enabled.contacts=false},c=>{c.enabled.hero=false},c=>{c.order.reverse()},c=>{c.order[1]=c.order[2]},
    c=>{c.values['hero.photo']='javascript:alert(1)'},c=>{c.values['hero.photo']='/uploads/../private.png'},c=>{c.values['reviews.link']='http://evil.example/'},
    c=>{c.values['seo.title']=''},c=>{c.values['unknown']='private'},c=>{c.values['gifts.amounts']=[{amount:'-2'}]},
    c=>{c.values['gifts.amounts']=[{amount:'2000'},{amount:'2000'}]},c=>{c.values['faq.questions']=[{question:'q',answer:'a',secret:'x'}]}
  ]) {
    const next=structuredClone(DEFAULT_SITE);mutate(next);assert.throws(()=>validateSiteContent(next));
  }
  const next=structuredClone(DEFAULT_SITE);next.enabled.reviews=false;next.values['faq.questions'].push({question:'Новый вопрос',answer:'Новый ответ'});
  assert.equal(validateSiteContent(next).enabled.reviews,false);
  assert.equal(validateSiteContent(next).values['faq.questions'].length,8);
});
test('website SEO is rendered in raw HTML, escapes markup and embeds only the published snapshot',()=>{
  const template=fs.readFileSync(require('node:path').join(__dirname,'../../landing/index.html'),'utf8');
  const content=structuredClone(DEFAULT_SITE);
  content.values['seo.title']='Новый <script> & "заголовок"';
  content.values['seo.description']='Описание </script><script>alert(1)</script>';
  content.values['seo.ogImage']='/images/first-meeting.jpg';
  content.enabled.reviews=false;
  const html=renderWebsiteHead(template,content,'https://club.horseclub68.ru');
  assert.match(html,/<title>Новый &lt;script&gt; &amp; &quot;заголовок&quot;<\/title>/);
  assert.match(html,/property="og:image" content="https:\/\/club.horseclub68.ru\/images\/first-meeting.jpg"/);
  const payload=html.match(/<script type="application\/json" id="website-content">(.*?)<\/script>/s)[1];
  assert.ok(!payload.includes('<'));
  assert.deepEqual(JSON.parse(payload),content);
  assert.ok(!html.includes('<script>alert(1)</script>'));
});
test('website admin API is administrator-only, published API never returns drafts or history',async()=>{
  const fake={published:async()=>({version:1,content:DEFAULT_SITE}),admin:async()=>({draft:'secret draft'}),saveDraft:async()=>({revision:2})};
  const secret='website-test-secret-only-not-production-123456';
  const roles=['MANAGER','TRAINER','VET','GROOM','STABLE_WORKER','ADMIN','OWNER'];
  const users=Object.fromEntries(roles.map((role,index)=>{const id='00000000-0000-4000-8000-00000000000'+(index+1);return [id,{id,email:'fake@example.test',role,crmAccess:true,tokenVersion:1}]}));
  const token=role=>{const user=Object.values(users).find(u=>u.role===role);return 'Bearer '+sign({sub:user.id,email:user.email,role,authVersion:'1'},secret,{expiresIn:60})};
  const module=await Test.createTestingModule({imports:[WebsiteModule]})
    .overrideProvider(AUTH_OPTIONS).useValue({secret})
    .overrideProvider(PrismaService).useValue({user:{findUnique:async({where})=>users[where.id]??null}})
    .overrideProvider(WebsiteService).useValue(fake)
    .compile();
  const app=module.createNestApplication();app.setGlobalPrefix('api');await app.init();
  try{
    const agent=request(app.getHttpServer());
    assert.deepEqual((await agent.get('/api/public/site').expect(200)).body,{version:1,content:DEFAULT_SITE});
    for(const role of ['MANAGER','TRAINER','VET','GROOM','STABLE_WORKER']) {
      await agent.get('/api/website').set('Authorization',token(role)).expect(403);
      await agent.put('/api/website/draft').set('Authorization',token(role)).send({}).expect(403);
      await agent.post('/api/website/publish').set('Authorization',token(role)).send({}).expect(403);
    }
    await agent.get('/api/website').expect(401);
    for(const role of ['ADMIN','OWNER']) assert.equal((await agent.get('/api/website').set('Authorization',token(role)).expect(200)).body.draft,'secret draft');
  }finally{await app.close()}
});
