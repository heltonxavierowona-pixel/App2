// Affichage terminal : chaque cerveau a sa couleur.
import readline from 'node:readline';

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code) => (s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : String(s));
export const color = {
  bold: c('1'),
  dim: c('2'),
  red: c('31'),
  green: c('32'),
  yellow: c('33'),
  blue: c('34'),
  magenta: c('35'),
  cyan: c('36'),
  gray: c('90'),
};

const BRAIN_STYLE = {
  architect: { icon: '🏛 ', name: 'Architecte', paint: color.blue },
  designer: { icon: '🎨', name: 'Designer', paint: color.magenta },
  coder: { icon: '⌨️ ', name: 'Codeur', paint: color.green },
  system: { icon: '⚙️ ', name: 'Triade', paint: color.gray },
};

export function banner(brains) {
  const lines = [
    color.bold('  ▲ TRIADE') + color.gray('  — trois cerveaux, un seul projet'),
    '',
    ...Object.entries(brains).map(([role, b]) => {
      const s = BRAIN_STYLE[role];
      return `  ${s.icon} ${s.paint(s.name.padEnd(11))} ${color.gray(`${b.provider}/${b.model}`)}`;
    }),
    '',
  ];
  return lines.join('\n');
}

/** Crée le gestionnaire d'événements qui affiche la progression des cerveaux. */
export function createRenderer({ verbose = false, out = process.stdout } = {}) {
  let streaming = null; // rôle en cours de streaming de texte
  const write = (s) => out.write(s);
  const endStream = () => {
    if (streaming) write('\n');
    streaming = null;
  };
  const tag = (role) => {
    const s = BRAIN_STYLE[role] || BRAIN_STYLE.system;
    return s.paint(`${s.icon} ${s.name}`);
  };

  return (ev) => {
    switch (ev.type) {
      case 'phase':
        endStream();
        write(`\n${tag(ev.role)} ${color.bold(ev.text)}\n`);
        break;
      case 'text_delta':
        if (streaming !== ev.role) {
          endStream();
          write(`${tag(ev.role)} ${color.gray('›')} `);
          streaming = ev.role;
        }
        write(ev.text);
        break;
      case 'turn_end':
        endStream();
        break;
      case 'tool_call':
        endStream();
        write(`  ${color.gray('↳')} ${color.cyan(ev.summary || ev.name)}${!ev.summary && ev.input ? color.gray(' ' + JSON.stringify(ev.input).slice(0, 120)) : ''}\n`);
        break;
      case 'tool_result':
        if (ev.isError) write(`    ${color.red('✗ ' + String(ev.content).split('\n')[0].slice(0, 200))}\n`);
        else if (verbose) write(color.gray(`    ${String(ev.content).slice(0, 300).replace(/\n/g, '\n    ')}\n`));
        break;
      case 'verdict':
        endStream();
        write(`${tag(ev.role)} ${ev.verdict?.approved ? color.green(ev.text) : color.yellow(ev.text)}\n`);
        if (!ev.verdict?.approved) for (const i of ev.verdict.issues.slice(0, 8)) write(color.gray(`    • [${i.severity || '?'}] ${i.file ? i.file + ' : ' : ''}${i.problem || ''}\n`));
        break;
      case 'warning':
        endStream();
        write(`${color.yellow('⚠ ' + ev.text)}\n`);
        break;
      case 'info':
        endStream();
        write(`${color.gray('· ' + ev.text)}\n`);
        break;
      case 'done':
        endStream();
        write(`\n${color.green('✔ ' + ev.text)}\n`);
        break;
      default:
        break;
    }
  };
}

/** Question oui/non/toujours pour les permissions. */
export function createPrompter(rl) {
  return async (question, { dangerous } = {}) => {
    const choices = dangerous ? '[o]ui / [n]on' : '[o]ui / [t]oujours pour cet outil / [n]on';
    const answer = (await ask(rl, `\n${color.yellow('?')} ${question}\n  ${color.gray(choices)} › `)).trim().toLowerCase();
    if (['o', 'oui', 'y', 'yes'].includes(answer)) return 'y';
    if (!dangerous && ['t', 'toujours', 'a', 'always'].includes(answer)) return 'a';
    return 'n';
  };
}

export function ask(rl, question) {
  return new Promise((resolve) => rl.question(question, resolve));
}

/** Saisie masquée (jetons, clés API). */
export function askHidden(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => {
      if (s.includes(question)) rl.output.write(s);
      else if (s === '\r\n' || s === '\n') rl.output.write('\n');
      else rl.output.write('•');
    };
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}
