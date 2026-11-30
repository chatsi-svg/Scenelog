let current;
const ready=Promise.withResolvers();
export const environmentReady=ready.promise;
export function configureNativeEnvironment(value) {
    if (current) throw new Error('Native environment is already configured.');
    if (!value?.context || typeof value.fetch !== 'function')
        throw new Error('Native environment is incomplete.');
    current = value;
    ready.resolve(value);
}
export function getNativeEnvironment() {
    if (!current) throw new Error('Native environment has not been configured.');
    return current;
}
