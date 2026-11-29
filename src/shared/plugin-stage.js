export async function runPluginStage(stage, input, headers, signal) {
    const response = await fetch('/api/plugins/scene-reader-jev/execute/' + stage, {
        method: 'POST', headers: {...headers, 'Content-Type': 'application/json'},
        body: JSON.stringify(input), signal,
    });
    if (!response.ok) {
        const reason = response.status === 404 ? '씬로그 서버 플러그인을 업데이트해 주세요.' : '서버 실행에 실패했습니다.';
        throw new Error(reason + ' (' + stage + ', HTTP ' + response.status + ')');
    }
    return response.json();
}
