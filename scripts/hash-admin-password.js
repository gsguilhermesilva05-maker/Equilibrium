import bcrypt from 'bcryptjs';

if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
  console.error('Execute npm run admin:hash em um terminal interativo para informar a senha sem exibi-la.');
  process.exit(1);
}

function readSecret(prompt) {
  return new Promise((resolve, reject) => {
    process.stdout.write(prompt);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    let value = '';
    const onData = (chunk) => {
      const key = chunk.toString('utf8');
      if (key === '\u0003') { cleanup(); reject(new Error('OperaÃ§Ã£o cancelada.')); return; }
      if (key === '\r' || key === '\n') { process.stdout.write('\n'); cleanup(); resolve(value); return; }
      if (key === '\u007f' || key === '\b') { value = value.slice(0, -1); return; }
      if (key >= ' ' && key !== '\u007f' && value.length < 200) { value += key; process.stdout.write('*'); }
    };
    const cleanup = () => { process.stdin.off('data', onData); process.stdin.setRawMode(false); };
    process.stdin.on('data', onData);
  });
}

try {
  const first = await readSecret('Nova senha administrativa (mÃ­nimo 16 caracteres): ');
  const second = await readSecret('Confirme a senha administrativa: ');
  if (first.length < 16 || first !== second) throw new Error('As senhas nÃ£o correspondem ou tÃªm menos de 16 caracteres.');
  console.log(await bcrypt.hash(first, 12));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
