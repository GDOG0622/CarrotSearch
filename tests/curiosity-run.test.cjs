const { test } = require('node:test');
const assert = require('node:assert/strict');
const { runCuriosityCheck } = require('../plugin/curiosity-run');

function fixture(replies) {
    const calls = [], writes = [];
    const args = {
        user: 'u', config: { apiProfileId: 'profile', apiModel: 'model', customPrompt: '自定义', searxngUrl: 'http://127.0.0.1:8889' },
        scheme: { charName: '阿甲', worldBook: '阿甲搜索' },
        loadCard: async () => ({ name: '阿甲', description: '角色人设' }),
        loadWorld: async () => ({ entries: { 1: { comment: '之前搜索', content: '猫', carrotSearch: { type: 'summary', timestamp: '2026-01-01' } } } }),
        callAI: async (...args) => { calls.push(args); return replies.shift(); },
        search: async (url, query) => [{ title: '文章', url: 'https://example.com', content: `${url} ${query}` }],
        save: async (...args) => writes.push(args),
        now: () => new Date('2026-10-27T14:30:00Z'), random: () => 0.25, makeId: () => 'id-1',
    };
    return { args, calls, writes };
}

test('a no-search decision stops without search, summary or worldbook write', async () => {
    const f = fixture(['{"search":false}']);
    f.args.search = () => { throw Error('unexpected search'); };
    assert.deepEqual(await runCuriosityCheck(f.args), { searched: false });
    assert.equal(f.calls.length, 1);
    assert.equal(f.writes.length, 0);
    assert.match(f.calls[0][3], /角色人设[\s\S]*自定义[\s\S]*之前搜过猫|角色人设[\s\S]*自定义[\s\S]*之前搜索/);
});

test('a search decision uses actual results to produce one paired write', async () => {
    const f = fixture(['{"search":true,"query":"小猫纸箱"}', '{"title":"纸箱","summary":"了解了猫喜欢纸箱","keywords":["猫","纸箱"]}']);
    const result = await runCuriosityCheck(f.args);
    assert.equal(result.searched, true);
    assert.equal(f.calls.length, 2);
    assert.match(f.calls[1][3], /https:\/\/example.com/);
    assert.equal(f.writes.length, 1);
    assert.equal(f.writes[0][1], '阿甲搜索');
    assert.equal(f.writes[0][2].query, '小猫纸箱');
    assert.deepEqual(f.writes[0][2].summary.keywords, ['猫', '纸箱']);
});

test('empty results or invalid model output never save fabricated records', async () => {
    const empty = fixture(['{"search":true,"query":"小猫"}']);
    empty.args.search = async () => [];
    await assert.rejects(runCuriosityCheck(empty.args), /没有返回/);
    assert.equal(empty.writes.length, 0);
    const bad = fixture(['{"search":true,"query":"小猫"}', '{"title":"猫","summary":"内容","keywords":[]}']);
    await assert.rejects(runCuriosityCheck(bad.args), /关键词/);
    assert.equal(bad.writes.length, 0);
});

function historyEntries(queries) {
    return Object.fromEntries(queries.map((query, index) => [index, {
        disable: true,
        content: `搜索时间：2026-10-27 14:${String(index).padStart(2,'0')}:00\n搜索词：${query}\n\n搜索结果`,
        carrotSearch: { source:'carrot-autonomous-search', type:'detail', timestamp:`2026-10-27 14:${String(index).padStart(2,'0')}:00` },
    }]));
}

test('treats disabled detail entries as history and skips semantically repeated festival topic', async () => {
    const f = fixture(['{"search":true,"query":"万圣节装扮"}', '{"repeated":true}']);
    f.args.loadWorld = () => ({entries:historyEntries(['万圣节食谱'])});
    let searched = false;
    f.args.search = async () => { searched = true; return []; };
    const result = await runCuriosityCheck(f.args);
    assert.deepEqual(result, {searched:false,reason:'repeated_topic'});
    assert.equal(searched,false);
    assert.match(f.calls[0][3], /万圣节食谱/);
    assert.match(f.calls[1][3], /万圣节装扮[\s\S]*万圣节食谱/);
    assert.equal(f.writes.length,0);
});

test('a distinct topic proceeds through search and summary after topic check', async () => {
    const f = fixture(['{"search":true,"query":"小猫纸箱"}', '{"repeated":false}', '{"title":"纸箱","summary":"了解了猫喜欢纸箱","keywords":["猫","纸箱"]}']);
    f.args.loadWorld = () => ({entries:historyEntries(['万圣节食谱'])});
    assert.equal((await runCuriosityCheck(f.args)).searched,true);
    assert.equal(f.calls.length,3);
    assert.equal(f.writes.length,1);
});

test('exact repeat and invalid topic checks cannot perform searches', async () => {
    const exact = fixture(['{"search":true,"query":" 万圣节食谱！ "}']);
    exact.args.loadWorld = () => ({entries:historyEntries(['万圣节食谱'])});
    assert.equal((await runCuriosityCheck(exact.args)).reason,'repeated_topic');
    assert.equal(exact.calls.length,1);
    assert.equal(exact.writes.length,0);
    const invalid = fixture(['{"search":true,"query":"装扮"}', '{"repeated":"false"}']);
    invalid.args.loadWorld = () => ({entries:historyEntries(['万圣节食谱'])});
    let didSearch = false; invalid.args.search = () => { didSearch = true; };
    await assert.rejects(runCuriosityCheck(invalid.args),/去重判断/);
    assert.equal(didSearch,false);
});

test('chat is read only when enabled and only injected into the decision prompt', async () => {
    const enabled = fixture(['{"search":true,"query":"星星"}', '{"title":"星星","summary":"了解星星","keywords":["星星"]}']);
    enabled.args.config.includeChat = true; enabled.args.config.chatMessageCount = 2;
    const reads=[]; enabled.args.loadChat = async (...args) => { reads.push(args); return [{name:'我',text:'我们来聊星空'},{name:'阿甲',text:'我想看星星'}]; };
    await runCuriosityCheck(enabled.args);
    assert.deepEqual(reads,[['u','阿甲',2]]);
    assert.match(enabled.calls[0][3], /我们来聊星空/);
    assert.doesNotMatch(enabled.calls[1][3], /我们来聊星空/);
    const disabled = fixture(['{"search":false}']);
    disabled.args.loadChat = () => { throw Error('must not read chat'); };
    await runCuriosityCheck(disabled.args);
    assert.doesNotMatch(disabled.calls[0][3], /最近聊天记录/);
});

test('enabled chat with invalid floor count fails before sending any prompt', async () => {
    const f = fixture([]); f.args.config.includeChat = true; f.args.config.chatMessageCount = 0;
    f.args.loadChat = () => { throw Error('should not read'); };
    await assert.rejects(runCuriosityCheck(f.args),/聊天楼数/);
    assert.equal(f.calls.length,0);
});
