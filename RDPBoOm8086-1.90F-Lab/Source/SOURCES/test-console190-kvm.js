'use strict';
// Existing 1.70H KVM regression against the complete 1.90 page, offline.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),Module=require('node:module');
const file=path.join(__dirname,'test-console170h.js');let src=fs.readFileSync(file,'utf8');
function one(a,b){assert.equal(src.split(a).length,2,'Missing KVM test marker');src=src.replace(a,()=>b)}
one("require('./build-console170h')","require('./build-console190')");
one("assert.match(html,/Trusted, isolated LAN/);assert.match(html,/LAN TEXT/);","assert.match(html,/Trusted connections only/);assert.match(html,/COM TEXT/);");
one('const document=new Node(),window=new Node();',"get('linkMode').value='lan';get('baud').value='9600';const document=new Node(),window=new Node();");
src=src.replace('Full 1.70H console:','Full 1.90 KVM console:');
const m=new Module(file,module);m.filename=file;m.paths=module.paths;m._compile(src,file);
