// The bundled backlog sends judgments through the same Jev routes as the scene reader.
function register100logConnections(router, {pathsFor, load, storageHandler}) {
    router.post('/100log/connections/status', storageHandler(async (request, response) => {
        const files = pathsFor(request);
        const keys = await load(files.root, files.secret, {});
        response.json({version:1, providers:{
            typesafe:{saved:Boolean(keys.jevKey)},
            nanogpt:{saved:Boolean(keys.nanoJevKey), shared:Boolean(keys.nanoJevKey)},
        }});
    }));
}
module.exports = {register100logConnections};
