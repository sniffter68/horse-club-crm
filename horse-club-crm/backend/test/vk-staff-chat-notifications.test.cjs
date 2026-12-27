const assert = require('node:assert/strict');
const { test } = require('node:test');
require('reflect-metadata');
const { queueTrainingConfirmation } = require('../dist/vk-bot/vk-training-notifications');
const { VkNotifications } = require('../dist/vk-bot/vk-delivery.module');
const { vkStaffChatPeerId, staffChatsEnabled, vkStaffChatNotificationPending, staffChatNotificationPending,
  queueStaffChatBooking, queueStaffTrainingChange, queueStaffTrainingCancellation, readStaffBooking } = require('../dist/settings/staff-chat-notifications');

const vk = 2000000042n;
const tg = '-1001234567890';
async function withChats(vkId, tgId, work) {
  const values = { VK_STAFF_CHAT_PEER_ID: vkId, TELEGRAM_STAFF_CHAT_ID: tgId };
  const old = {};
  for (const [k,v] of Object.entries(values)) {
    old[k] = process.env[k];
    if (v === undefined) delete process.env[k]; else process.env[k] = String(v);
  }
  try { await work(); }
  finally { for (const [k,v] of Object.entries(old)) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  } }
}
function outbox() {
  const vkRows = new Map(), tgRows = new Map();
  const model = rows => ({ upsert: async ({ create }) => { if (!rows.has(create.key)) rows.set(create.key, create); } });
  return { vkRows, tgRows, tx: { vkNotification: model(vkRows), telegramNotification: model(tgRows),
    clubNotificationSettings: { findUnique: async () => ({ trainerNewBooking: false }) } } };
}
const before = {
  startTime: new Date('2026-12-21T11:00:00Z'), endTime: new Date('2026-12-21T12:00:00Z'),
  trainer: null, trainingType: 'Dressage', arena: { id: 'a', name: 'Arena' },
  notes: 'SECRET NOTE', participants: [{ id: 'b', client: { id: 'c', name: 'Alice', phone: 'SECRET PHONE' },
    horse: { id: 'h', name: 'Horse' }, amount: 1500 }],
};
const after = { ...before, startTime: new Date('2026-12-21T12:00:00Z'), endTime: new Date('2026-12-21T13:00:00Z'),
  trainer: { id: 't', name: 'Trainer' }, arena: { id: 'new', name: 'New Arena' },
  participants: [{ ...before.participants[0], horse: { id: 'other', name: 'Other Horse' } }] };
const change = 'lesson:1:change:01234567-89ab-cdef-0123-456789abcdef';
test('valid VK chat is independent of Telegram, accepts only positive chat offsets', async () => {
  for (const bad of [undefined, '', '0', '-1001234567890', '42', '2000000000', '2000000001.0', '2e9', '02000000001', '2147483648']) {
    await withChats(bad, undefined, async () => {
      assert.equal(vkStaffChatPeerId(), undefined);
      assert.equal(staffChatsEnabled(), false);
      const h=outbox();
      await queueTrainingConfirmation(h.tx, 'lesson:1:created', before);
      assert.equal(h.vkRows.size, 0); assert.equal(h.tgRows.size, 0);
    });
  }
  for (const [v,t] of [[vk,undefined],[undefined,tg],[vk,tg]]) {
    await withChats(v,t,async () => {
      const h=outbox();
      assert.equal(staffChatsEnabled(),true);
      for (let i=0;i<2;i++) await queueTrainingConfirmation(h.tx,'lesson:1:created',before);
      await queueTrainingConfirmation(h.tx,'booking:2:created',before);
      assert.equal(h.vkRows.size,v ? 2 : 0); assert.equal(h.tgRows.size,t ? 2 : 0);
      for (const row of [...h.vkRows.values(),...h.tgRows.values()]) {
        assert.match(row.message,/Alice.*Horse/);
        assert.match(row.message,/14:00.*15:00/);
        assert.doesNotMatch(row.message,/SECRET|1500/);
        assert.match(row.message,/crm\.horseclub68\.ru\/schedule/);
      }
      if(v&&t) assert.deepEqual([...h.vkRows.values()].map(x=>x.message), [...h.tgRows.values()].map(x=>x.message));
    });
  }
});

test('both channels queue actual changes and cancellations once, VK-only reads shared booking snapshots', async () => {
  await withChats(vk,tg,async () => {
    const h=outbox();
    await queueStaffTrainingChange(h.tx,change,before,before);
    assert.equal(h.vkRows.size,0);
    for(let i=0;i<2;i++) {
      await queueStaffTrainingChange(h.tx,change,before,after);
      await queueStaffTrainingCancellation(h.tx,'lesson:1:cancelled',after,true);
      await queueStaffTrainingCancellation(h.tx,'booking:2:cancelled',before);
    }
    assert.equal(h.vkRows.size,3); assert.equal(h.tgRows.size,3);
    const vrows=[...h.vkRows.values()], trows=[...h.tgRows.values()];
    assert.deepEqual(vrows.map(x=>x.message),trows.map(x=>x.message));
    assert.match(vrows[0].message,/Arena.*New Arena/);
    assert.match(vrows[0].message,/Horse.*Other Horse/);
    assert.match(vrows[0].message,/Trainer/);
    assert.match(vrows[0].message,/14:00.*15:00/);
    for(const row of vrows) {
      assert.equal(row.peerId,vk);
      assert.equal(vkStaffChatNotificationPending(row.key,vk),true);
      assert.equal(vkStaffChatNotificationPending(row.key,vk+1n),false);
      assert.equal(staffChatNotificationPending(row.key,tg),false);
    }
    assert.equal(vkStaffChatNotificationPending(trows[0].key,vk),false);
    await queueStaffChatBooking(h.tx,'lesson:1:cancelled','invalid');
    assert.equal(h.vkRows.size,3);
  });
  await withChats(vk,undefined,async () => {
    const h=outbox();
    h.tx.booking={findUnique:async ({select})=>{
      assert.equal(select.client.select.phone,undefined);
      return {id:'b',startTime:before.startTime,endTime:before.endTime,serviceType:'dressage',
        client:before.participants[0].client,horse:before.participants[0].horse,trainer:null,arena:null};
    }};
    assert.equal((await readStaffBooking(h.tx,'b')).participants[0].horse.name,'Horse');
    await queueStaffTrainingCancellation(h.tx,'booking:b:cancelled',before);
    assert.equal(h.vkRows.size,1); assert.equal(h.tgRows.size,0);
  });
});
function worker(rows, {error, declineClaim=false}={}) {
  const sent=[], claims=[], updates=[];
  const orm={vkNotification:{
    findMany:async()=>rows.filter(r=>!r.sentAt&&r.attemptCount<5).map(r=>({...r})),
    updateMany:async({where,data})=>{
      claims.push({where,data});
      const row=rows.find(r=>r.id===where.id&&!r.sentAt&&(where.attemptCount===undefined||r.attemptCount===where.attemptCount));
      if(!row||declineClaim&&typeof data.attemptCount==='object')return {count:0};
      Object.entries(data).forEach(([k,v])=>row[k]=k==='attemptCount'&&typeof v==='object'?row[k]+v.increment:v);
      return {count:1};
    },
    update:async({where,data})=>{
      updates.push(data);
      const row=rows.find(r=>r.id===where.id);
      Object.entries(data).forEach(([k,v])=>row[k]=k==='attemptCount'&&typeof v==='object'?row[k]+v.increment:v);
    },
  }};
  const w=new VkNotifications(orm);
  w.logger.warn=()=>{}; w.logger.log=()=>{};
  w.vk={api:{messages:{send:async request=>{sent.push(request);if(error)throw error;}}}};
  return {w,sent,claims,updates};
}
const row=(id,peerId=vk,key='staff-chat|vk|new-booking|lesson:1:created')=>({id,peerId,key,message:'test',sentAt:null,attemptCount:0,nextAttemptAt:new Date(0)});
test('VK delivery rechecks configured group, suppresses stale, cross-channel, and malformed rows',async ()=>{
  await withChats(vk,undefined,async()=>{
    const rows=[row('good'),row('old',vk+1n),row('private',42n),row('bad',vk,'staff-chat|vk|new-booking|lesson:1:cancelled'),row('wrong',vk,'staff-chat|telegram|new-booking|lesson:1:created')];
    const h=worker(rows); await h.w.flush(); await h.w.flush();
    assert.equal(h.sent.length,1); assert.equal(h.sent[0].peer_id,Number(vk));
    assert.equal(h.sent[0].keyboard,undefined); assert.notEqual(h.sent[0].random_id,0);
    assert.ok(rows[0].sentAt instanceof Date);
    assert.ok(rows.slice(1).every(r=>r.attemptCount===5 && r.sentAt===null));
  });
  await withChats(undefined,tg,async()=>{
    const h=worker([row('disabled')]); await h.w.flush(); assert.equal(h.sent.length,0);
  });
});
test('VK staff delivery performs atomic claim, retries with stable random_id and no double attempt increment', async ()=>{
  await withChats(vk,undefined,async()=>{
    const rows=[row('retry')];
    const h=worker(rows,{error:new Error('timeout')});
    await h.w.flush(); await h.w.flush();
    assert.equal(rows[0].attemptCount,2);
    assert.equal(h.sent.length,2);
    assert.equal(h.sent[0].random_id,h.sent[1].random_id);
    assert.equal(h.claims[0].where.attemptCount,0);
    assert.equal(h.claims[1].where.attemptCount,1);
    const h2=worker([row('already claimed')],{declineClaim:true});await h2.w.flush();assert.equal(h2.sent.length,0);
  });
});
