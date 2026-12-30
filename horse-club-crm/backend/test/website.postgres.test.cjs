const assert=require('node:assert/strict');
const {test}=require('node:test');
const {PrismaClient}=require('@prisma/client');
const {WebsiteService}=require('../dist/website/website.service');
const {DEFAULT_SITE}=require('../dist/website/site-definition');
const url=process.env.WEBSITE_TEST_DATABASE_URL;
test('website PostgreSQL: migration seed, draft privacy, concurrent saves and atomic publish/restore', {skip:!url}, async()=>{
  const target=new URL(url);
  assert.equal(target.hostname,'127.0.0.1');assert.equal(target.port,'55439');assert.equal(target.pathname,'/website_cms_rehearsal');
  const prisma=new PrismaClient({datasources:{db:{url}}});
  const service=new WebsiteService(prisma);
  const user='00000000-0000-4000-8000-000000000001';
  try {
    assert.equal(await prisma.websiteVersion.count(),1);
    const original=await service.published(); assert.equal(original.version,1);assert.deepEqual(original.content,DEFAULT_SITE);
    const admin=await service.admin();assert.deepEqual(admin.draft.content,admin.published.content);
    const draft=structuredClone(admin.draft.content);draft.values['hero.title']='Локальная проверка CMS';draft.enabled.reviews=false;draft.values['seo.title']='Проверка SEO';
    const writes=await Promise.allSettled([service.saveDraft(admin.draft.revision,draft,user),service.saveDraft(admin.draft.revision,structuredClone(DEFAULT_SITE),user)]);
    assert.equal(writes.filter(r=>r.status==='fulfilled').length,1);assert.equal(writes.filter(r=>r.status==='rejected').length,1);
    const state=await service.admin();
    let revision=state.draft.revision;
    if(state.draft.content.values['hero.title']!==draft.values['hero.title']) revision=(await service.saveDraft(revision,draft,user)).revision;
    assert.deepEqual(await service.published(),original);
    const pubs=await Promise.allSettled([service.publish(revision,user),service.publish(revision,user)]);
    assert.equal(pubs.filter(r=>r.status==='fulfilled').length,1);assert.equal(pubs.filter(r=>r.status==='rejected').length,1);
    const pub=await service.published();assert.equal(pub.version,2);assert.equal(pub.content.values['hero.title'],'Локальная проверка CMS');assert.equal(pub.content.enabled.reviews,false);
    assert.deepEqual((await service.version(1)).content,DEFAULT_SITE);
    const current=await service.admin();const restored=await service.restore(1,current.draft.revision,user);
    assert.equal((await service.published()).version,2);assert.deepEqual(restored.content,DEFAULT_SITE);
    const repub=await service.publish(restored.revision,user);assert.equal(repub.published.version,3);assert.deepEqual((await service.published()).content,DEFAULT_SITE);
    await assert.rejects(service.publish(repub.revision,user),/Нет изменений/);
    const bad=structuredClone(DEFAULT_SITE);bad.values['hero.photo']='/uploads/00000000-0000-4000-8000-000000000001.jpg';
    await assert.rejects(service.saveDraft(repub.revision,bad,user),/Изображение недоступно/);
    assert.equal(await prisma.websiteVersion.count(),3);
  }finally{await prisma.$disconnect()}
});
