const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('loads the newest chat for the requested user and character, preserving requested recent floors', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'carrot-chat-'));
    try {
        const plugin = path.join(root,'plugins','carrotsearch'); fs.mkdirSync(plugin,{recursive:true});
        fs.copyFileSync(path.join(__dirname,'../plugin/support.js'),path.join(plugin,'support.js'));
        const directory = path.join(root,'data','u','chats','角色'); fs.mkdirSync(directory,{recursive:true});
        const lines = items => [JSON.stringify({chat_metadata:{}}),...items.map(item=>JSON.stringify(item))].join('\n');
        const older = path.join(directory,'older.jsonl'); const newer = path.join(directory,'newer.jsonl');
        fs.writeFileSync(older,lines([{name:'角色',mes:'旧存档'}]));
        fs.writeFileSync(newer,lines([{name:'我',is_user:true,mes:'第一楼'},{name:'系统',is_system:true,mes:'系统提示'},{name:'角色',mes:'第二楼'},{name:'我',is_user:true,mes:'第三楼'}]));
        fs.utimesSync(older,new Date('2026-01-01'),new Date('2026-01-01'));
        fs.utimesSync(newer,new Date('2026-02-01'),new Date('2026-02-01'));
        const support = require(path.join(plugin,'support.js'));
        assert.deepEqual(support.loadRecentChat('u','角色',2),[{name:'角色',text:'第二楼'},{name:'我',text:'第三楼'}]);
        assert.deepEqual(support.loadRecentChat('u','另一个角色',10),[]);
        assert.throws(()=>support.loadRecentChat('u','../角色',2),/无效/);
    } finally { fs.rmSync(root,{recursive:true,force:true}); }
});
