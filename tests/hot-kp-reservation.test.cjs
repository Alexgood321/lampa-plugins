'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {prepare,settle}=require('../scripts/hot-kp-reservation.cjs');
const now=new Date('2026-12-07T13:00:00Z'),date='2026-12-07';
test('failed publication keeps reserved spend, next run cannot repeat the budget',()=>{
 const first=prepare({daily_budget:{date,used:70}},null,now,'a');
 assert.equal(first.ledger.allowance,45);
 const next=prepare({daily_budget:{date,used:70}},first.ledger,now,'b');
 assert.equal(next.ledger.carried,115);assert.equal(next.ledger.allowance,16);
 assert.equal(next.cache.daily_budget.used,115);
});
test('successful run releases unused portion only after verified accounting',()=>{
 const first=prepare({daily_budget:{date,used:70}},null,now,'a');
 const done=settle({daily_budget:{date,used:91}},first.ledger,'a');
 assert.equal(done.actual,21);assert.equal(done.used,91);
 assert.throws(()=>settle({daily_budget:{date,used:116}},first.ledger,'a'));
 assert.throws(()=>settle({daily_budget:{date,used:90}},first.ledger,'b'));
});
test('day change, disabled API and reset boundary are conservative',()=>{
 const old={date:'2026-12-06',used:210};
 const first=prepare({daily_budget:old},old,now,'a',false);
 assert.equal(first.ledger.used,0);assert.equal(first.ledger.allowance,0);
 assert.throws(()=>prepare({},null,new Date('2026-12-07T23:59:00Z'),'a'));
 assert.throws(()=>prepare({daily_budget:{date,used:999}},null,now,'a'));
});
