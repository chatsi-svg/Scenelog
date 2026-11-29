// Hold the slot until the body (including a streaming reply) finishes.
function isModelRequest(path) {
    return /^\/api\/(?:backends\/(?:chat|text)-completions|kobold|novelai|horde)\/generate(?:-stream)?\/?$/.test(path)
        || /^\/api\/plugins\/scene-reader-jev\/(?:(?:nanogpt\/)?systemone|100log\/connections\/(?:jev|embeddings|import|nanogpt)|retrieval\/(?:query|vector\/(?:query|insert)))\/?$/.test(path)
        || /^\/api\/vector\/(?:query|insert)\/?$/.test(path)
        || path.startsWith('/proxy/');
}

function createModelRequestQueue() {
    const users = new Map();
    return function attach(context, user) {
        const owned = new Map();
        function finish(request) {
            const entry = owned.get(request);
            if (!entry) return;
            owned.delete(request);
            const queue = users.get(user);
            const first = queue.values().next().value === entry;
            queue.delete(entry);
            if (!queue.size) users.delete(user);
            else if (first) queue.values().next().value.start();
            entry.start();
        }
        context.on('requestfinished', finish);
        context.on('requestfailed', finish);
        context.on('close', () => { for (const request of owned.keys()) finish(request); });
        return async function forward(route, current) {
            const request = route.request();
            const queue = users.get(user) || new Set();
            users.set(user, queue);
            let start;
            const ready = new Promise(resolve => { start = resolve; });
            const entry = { start };
            owned.set(request, entry);
            queue.add(entry);
            if (queue.size === 1) start();
            await ready;
            if (!owned.has(request)) return;
            try {
                if (!current()) return await route.fulfill({status:409,json:{error:'source changed'}});
                await route.continue();
            } catch {
                const wasOpen = owned.has(request);
                finish(request);
                if (wasOpen) await route.abort().catch(() => {});
            }
        };
    };
}
module.exports = {createModelRequestQueue, isModelRequest};
