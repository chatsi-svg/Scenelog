// Derived from SillyTavern 1.19.1 under AGPL-3.0. See LICENSE.
export function createTimestampRuntime(host) {
function getMessageTimeStamp(timestamp = Date.now()) {
    const date = new Date(timestamp);
    return date.toISOString();
}
return {
    get getMessageTimeStamp() { return getMessageTimeStamp; },
    syncContext() {
    },
};
}
