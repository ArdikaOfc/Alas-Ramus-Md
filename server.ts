// server.ts — halaman status bot seperti bot MD klasik:
// jam WIB/WITA/WIT, cek nomor (/nowa), speedtest, ping.
// Dibuat dengan modul http bawaan Node, jadi tidak perlu install express.
import http from 'http';
import { exec } from 'child_process';
import { config } from './src/config.ts';
import { logInfo, logError } from './src/logger.ts';

const PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta http-equiv="refresh" content="10">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${config.botName}</title>
    <style>
        body {
            font-family: 'Arial', sans-serif;
            background-color: #1a1a1a;
            color: #ffffff;
            display: flex;
            flex-direction: column;
            justify-content: center;
            align-items: center;
            height: 100vh;
            margin: 0;
        }
        #clock { color: #ff9900; font-weight: bold; }
        .btn-custom { background-color: green; color: #fff; border: none; padding: 10px 18px; border-radius: 6px; text-decoration: none; }
        .muted { color: #9a9a9a; font-size: 13px; }
    </style>
</head>
<body>
    <div id="clock-container">
        <div id="clock-wib"></div>
        <div id="clock-wita"></div>
        <div id="clock-wit"></div>
        <div id="name">${config.botName}</div>
        <div class="muted">Owner: ${config.ownerName}</div>
        <div class="muted" id="status"></div>
    </div>
    <div class="container text-center">
        <a href="/ping" class="btn btn-custom">Ping</a>
    </div>
    <script>
        function updateClock() {
            const now = new Date();
            const timeStringWIB = now.toLocaleTimeString('en-US', { timeZone: 'Asia/Jakarta', hour12: false });
            const timeStringWITA = now.toLocaleTimeString('en-US', { timeZone: 'Asia/Makassar', hour12: false });
            const timeStringWIT = now.toLocaleTimeString('en-US', { timeZone: 'Asia/Jayapura', hour12: false });
            document.getElementById('clock-wib').textContent = timeStringWIB + " (WIB)";
            document.getElementById('clock-wita').textContent = timeStringWITA + " (WITA)";
            document.getElementById('clock-wit').textContent = timeStringWIT + " (WIT)";
        }
        setInterval(updateClock, 1000);
        updateClock();
        fetch('/status').then(r => r.json()).then(s => {
            document.getElementById('status').textContent =
                'Status: ' + s.status + ' • Uptime: ' + Math.floor(s.uptime / 60) + ' menit • Plugin: ' + s.plugins;
        }).catch(() => {});
    </script>
</body>
</html>`;

function send(res: any, code: number, body: string, type = 'text/html') {
    res.writeHead(code, { 'Content-Type': `${type}; charset=utf-8` });
    res.end(body);
}

function connect(PORT: number) {
    const app = http.createServer(async (req: any, res: any) => {
        const url = new URL(req.url, `http://localhost:${PORT}`);
        const conn: any = (globalThis as any).conn;
        try {
            if (url.pathname === '/') return send(res, 200, PAGE);

            if (url.pathname === '/ping') return send(res, 200, 'Ping successful', 'text/plain');

            if (url.pathname === '/status') {
                return send(res, 200, JSON.stringify({
                    bot: config.botName,
                    status: conn?.user ? 'connected' : 'connecting',
                    uptime: Math.floor(process.uptime()),
                    plugins: Object.keys((globalThis as any).plugins || {}).length
                }, null, 2), 'application/json');
            }

            if (url.pathname === '/nowa') {
                const q = url.searchParams.get('number') || '';
                if (!q) return send(res, 400, JSON.stringify({ error: 'Input Parameter Number is required' }), 'application/json');
                if (!q.includes('x')) return send(res, 400, JSON.stringify({ error: 'Parameter Number must contain at least one letter "x"' }), 'application/json');
                const random = (q.match(/x/g) || []).length;
                const total = Math.pow(10, random);
                const array: any[] = [];
                for (let i = 0; i < total; i++) {
                    const list = [...i.toString().padStart(random, '0')];
                    const result = q.replace(/x/g, () => list.shift() || '') + '@s.whatsapp.net';
                    try {
                        const v = await conn.onWhatsApp(result);
                        const exists = v[0]?.exists;
                        const info = exists ? await conn.fetchStatus(result).catch(() => ({})) : {};
                        array.push({ jid: result, exists, ...info });
                    } catch {
                        array.push({ jid: result, exists: false });
                    }
                }
                return send(res, 200, JSON.stringify({ result: array }, null, 2), 'application/json');
            }

            if (url.pathname === '/speedtest') {
                exec('speedtest', (error, stdout) => {
                    if (error) return send(res, 500, `Speedtest failed: ${error.message}`);
                    send(res, 200, `<h2>Speedtest Results</h2><pre>${stdout}</pre>`);
                });
                return;
            }

            send(res, 404, 'Not found', 'text/plain');
        } catch (e) {
            logError('server', e);
            send(res, 500, 'Internal error', 'text/plain');
        }
    });
    try {
        app.listen(PORT, () => logInfo(`Server status jalan di http://localhost:${PORT}`));
    } catch (e) {
        logError('server', e);
    }
    return app;
}

export default connect;
