let value;
export function configureSTHost(host) {
    if(value) throw new Error('Native SillyTavern host already configured');
    value=host;
}
export function getSTHost() {
    if(!value) throw new Error('Native SillyTavern host is not configured');
    return value;
}
