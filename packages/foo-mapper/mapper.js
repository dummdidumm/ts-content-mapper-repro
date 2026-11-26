// A minimal content mapper: every .foo file becomes `const value: number = 1; export default value;`
let buffer = Buffer.alloc(0);
const send = (msg) => { const body = Buffer.from(JSON.stringify(msg)); process.stdout.write(`Content-Length: ${body.length}\r\n\r\n`); process.stdout.write(body); };
process.stdin.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
        const header = buffer.indexOf('\r\n\r\n');
        if (header < 0) return;
        const length = Number(/Content-Length: (\d+)/i.exec(buffer.subarray(0, header).toString())[1]);
        if (buffer.length < header + 4 + length) return;
        const msg = JSON.parse(buffer.subarray(header + 4, header + 4 + length).toString());
        buffer = buffer.subarray(header + 4 + length);
        if (msg.id === undefined) continue;
        const result = {
            initialize: { positionEncoding: 'utf-16', diagnosticSource: 'foo' },
            openProject: {}, closeProject: {},
            transform: { text: 'const value: number = 1;\nexport default value;\n', extension: '.ts', mappings: [] }
        }[msg.method];
        send({ jsonrpc: '2.0', id: msg.id, result: result ?? null });
    }
});
