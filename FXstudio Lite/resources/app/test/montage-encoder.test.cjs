const {test}=require('node:test'),assert=require('node:assert/strict');
const {validate}=require('../montage-encoder.cjs');
test('Montage converter rejects malformed or oversized renderer messages',()=>{
 for(const job of [null,{id:'../file',bytes:new Uint8Array(100)},{id:12345678,bytes:new Uint8Array(100)},{id:'valid-id',bytes:[1,2,3]},{id:'valid-id',bytes:new Uint8Array(5)}])assert.throws(()=>validate(job));
 const valid={id:'render-test-123',bytes:new Uint8Array(100)};assert.equal(validate(valid),valid);
});
