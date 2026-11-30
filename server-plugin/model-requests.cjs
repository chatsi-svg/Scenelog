// Hold the slot until the body (including a streaming reply) finishes.
function isModelRequest(path) {
    return /^\/api\/(?:backends\/(?:(?:chat|text)-completions|kobold)|kobold|novelai|horde)\/generate(?:-stream)?\/?$/.test(path)
        || path==='/api/horde/generate-text'
        || /^\/api\/plugins\/scene-reader-jev\/(?:(?:nanogpt\/)?systemone|100log\/connections\/(?:jev|embeddings|import|nanogpt)|retrieval\/(?:query|vector\/(?:query|insert)))\/?$/.test(path)
        || /^\/api\/vector\/(?:query|insert)\/?$/.test(path)
        || path.startsWith('/proxy/');
}

function createModelRequestQueue() {
    const users = new Map();
    function start(user, queue) {
        if (queue.running) return;
        const entry = queue.entries[0];
        if (!entry) { users.delete(user); return; }
        queue.running = true;
        Promise.resolve().then(() => {
            entry.signal?.throwIfAborted();
            return entry.action();
        }).then(entry.resolve, entry.reject).finally(() => {
            entry.signal?.removeEventListener('abort', entry.cancel);
            queue.entries.shift();
            queue.running = false;
            start(user, queue);
        });
    }
    return function run(user, action, {signal} = {}) {
        signal?.throwIfAborted();
        const queue = users.get(user) || {running:false, entries:[]};
        users.set(user, queue);
        return new Promise((resolve,reject) => {
            const entry = {action,signal,resolve,reject};
            entry.cancel = () => {
                const position = queue.entries.indexOf(entry);
                if (position < 0 || (position === 0 && queue.running)) return;
                queue.entries.splice(position,1);
                signal.removeEventListener('abort',entry.cancel);
                reject(signal.reason);
            };
            queue.entries.push(entry);
            signal?.addEventListener('abort',entry.cancel,{once:true});
            start(user,queue);
        });
    };
}
module.exports = {createModelRequestQueue, isModelRequest};
