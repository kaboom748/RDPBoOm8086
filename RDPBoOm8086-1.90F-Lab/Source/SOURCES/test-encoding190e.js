'use strict';
const assert=require('node:assert/strict'),asm=require('./source/assemble');
const opt=s=>asm('%define OPT190E\n'+s),hex=s=>opt(s).bytes.toString('hex');
for(const [n,v] of [[127,'83ff7f'],[128,'81ff8000'],[65407,'81ff7fff'],[65408,'83ff80'],[65535,'83ffff']]){
 assert.equal(hex('cmp di, '+n),v);
}
assert.equal(hex('cmp byte [di], 255'),'803dff');
assert.equal(hex('mov di, 0xffff'),'bfffff');
assert.equal(asm('cmp di, 65535').bytes.toString('hex'),'81ffffff');
assert.equal(hex('jmp near tail\nret\ntail:\nret'),'eb01c3c3');
assert.equal(asm('jmp near tail\nret\ntail:\nret').bytes.toString('hex'),'e90100c3c3');
assert.equal(opt('jmp near tail\ntimes 128 db 0\ntail:\nret').bytes[0],0xe9);
assert.equal(opt('top:\ntimes 127 db 0\njmp near top').bytes[127],0xe9);
assert.equal(opt('top:\ntimes 120 db 0\njmp near top').bytes[120],0xeb);
const rel=opt('jmp near tail\njmp near tail\ntimes 123 db 0\ntail:\nret');
assert.equal(rel.bytes[0],0xeb);assert.equal(rel.bytes[2],0xeb);
assert.equal(rel.bytes.readInt8(1)+2,rel.symbols.get('tail'));
assert.equal(rel.bytes.readInt8(3)+4,rel.symbols.get('tail'));
assert.equal(hex('start:\ndb 0\nitem equ start+4\ncopy equ item\ndw item,copy'),'0004000400');
assert.throws(()=>opt('copy equ unknown'));
assert.throws(()=>opt('here:\ncopy equ here+65536'));
assert.throws(()=>opt('jmp short tail\ntimes 128 db 0\ntail:\nret'));
console.log('8086 signed immediate boundaries, branch layout and storage aliases passed.');
