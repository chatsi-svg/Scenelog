import { notifySceneReaderToast } from './toasts.js';
import {bindNanoJev} from './nanogpt-jev.js';

export function bindJevSettings(deps) {
    bindNanoJev(deps);
    const el = id => deps.document.getElementById(id);
    bindDecisionsSettings(deps, el);
    let busy = false;
    const setBusy = value => {
        busy = value;
        for (const id of ['sr-jev-save', 'sr-jev-test', 'sr-jev-connection', 'sr-official-jev-model', 'sr-nano-jev-model']) if (el(id)) el(id).disabled = value;
    };
    el('sr-jev-save')?.addEventListener('click', async () => {
        if (busy) return;
        const input = el('sr-jev-key'), key = String(input?.value || '').trim();
        setBusy(true);
        try {
            if (key) {
                deps.updateKeyStatus('공홈 · TypeSafe 연결 확인 중…');
                await deps.callJev({model:'jev-latest',state:{text:'Scene Reader connection test.'},questions:{connection:{type:'choice',instructions:'Is this explicitly a connection test?',criteria:{yes:'Explicit connection test.',no:'Not a connection test.'}}}},15000,null,{key});
            }
            const data = await deps.storagePost('key', {key});
            deps.serverKeyStatus = data.keyStatus;
            try { deps.localStorage.removeItem(deps.JEV_KEY_STORAGE); } catch { /* server copy is authoritative */ }
            deps.invalidateReasonerJobs();
            if (input.value.trim() === key) input.value = '';
            deps.updateKeyStatus();
            notifySceneReaderToast(deps.window, 'success', key ? '공홈 · TypeSafe 연결 확인 후 서버에 키를 저장했습니다.' : '사용 중인 Jev 키를 삭제했습니다.', '씬판독기');
        } catch (error) {
            deps.updateKeyStatus(error.message);
            notifySceneReaderToast(deps.window, 'error', `Jev 키를 저장하지 못했습니다. · ${error.message}`, '씬판독기');
        } finally { setBusy(false); }
    });
    el('sr-jev-toggle')?.addEventListener('click', () => {
        const input = el('sr-jev-key');
        if (input) input.type = input.type === 'password' ? 'text' : 'password';
    });
    el('sr-jev-test')?.addEventListener('click', async () => {
        if (busy) return;
        setBusy(true);
        try {
            if (el('sr-jev-key')?.value.trim()) throw new Error('새 키는 키 저장을 먼저 누르세요. 연결을 확인한 뒤 저장합니다.');
            await deps.testConnection();
        } catch (error) {
            deps.updateKeyStatus(error.message);
            notifySceneReaderToast(deps.window, 'error', error.message, '씬판독기');
        } finally { setBusy(false); }
    });
}

function bindDecisionsSettings(deps, el) {
    const input = el('sr-nano-decisions-key');
    const status = el('sr-nano-decisions-status');
    if (!input || !status) return;
    const buttons = ['save', 'share', 'delete'].map(action => el(`sr-nano-decisions-${action}`));
    async function request(route, body) {
        const response = await deps.fetch(`/api/plugins/scene-reader-jev/100log/connections/${route}`, {
            method: 'POST', headers: { ...deps.getRequestHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify(body), signal: AbortSignal.timeout(30000),
        });
        if (!response.ok) throw new Error(`Decisions 연결을 확인하지 못했습니다 (${response.status}).`);
        return response.json();
    }
    status.closest('details')?.addEventListener('toggle', async event => {
        if (!event.currentTarget.open) return;
        try {
            const state = (await request('status', {})).providers.nanogpt;
            if (!buttons[0].disabled) status.textContent = state.saved ? '서버에 연결 저장됨' : '저장된 Decisions 연결 없음';
        } catch (error) { status.textContent = error.message; }
    });
    async function update(body) {
        if (buttons[0].disabled) return;
        buttons.forEach(button => { button.disabled = true; });
        try {
            status.textContent = body.remove ? '연결 삭제 중…' : 'Decisions 연결 확인 중…';
            const result = await request('nanogpt', { provider: 'nanogpt', ...body });
            if (input.value.trim() === body.key) input.value = '';
            status.textContent = result.saved ? '연결 확인 완료 · 서버에 저장됨' : 'Decisions 연결 삭제됨';
        } catch (error) { status.textContent = error.message; }
        finally { buttons.forEach(button => { button.disabled = false; }); }
    }
    buttons[0].addEventListener('click', () => {
        const key = input.value.trim();
        if (key) void update({ key });
        else status.textContent = '새 API 키를 입력하세요.';
    });
    buttons[1].addEventListener('click', () => void update({}));
    buttons[2].addEventListener('click', () => void update({ remove: true }));
}
