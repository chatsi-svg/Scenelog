import {getNativeEnvironment} from './native/environment.js';

export const environment = getNativeEnvironment();
const context = environment.context;
export const eventSource = context.eventSource;
export const event_types = context.eventTypes;
export const extension_settings = context.extensionSettings;
export const chat_metadata = context.chatMetadata;
export const getRequestHeaders = () => context.getRequestHeaders();
export const setExtensionPrompt = (...args) => context.setExtensionPrompt(...args);
export const saveSettingsDebounced = (...args) => context.saveSettingsDebounced(...args);
export const isStreamingEnabled = () => Boolean(context.chatCompletionSettings?.stream_openai);
