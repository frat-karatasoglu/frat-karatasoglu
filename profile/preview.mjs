// Writes preview.html: the README in light and dark at GitHub's width. Open it in a browser.
import { readFile, writeFile } from 'node:fs/promises';

let md = (await readFile('README.md', 'utf8')).replace(/<details>[\s\S]*?<\/details>/, '');
const view = async (theme) => {
  let html = md.replace(/<picture>.*?<img src="([^"]*)-light\.svg"([^>]*)><\/picture>/g, (_, f, rest) => `<img src="${f}-${theme}.svg"${rest}>`);
  for (const f of new Set(html.match(/profile\/cards\/[\w-]+\.svg/g))) {
    html = html.replaceAll(f, `data:image/svg+xml;base64,${(await readFile(f)).toString('base64')}`);
  }
  return `<section class="${theme}"><main>${html}</main></section>`;
};
await writeFile('preview.html', `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Profile preview</title>
<style>body{margin:0}section{padding:24px 12px}.dark{background:#0d1117}.light{background:#fff}main{max-width:846px;margin:auto}p{margin:0 0 16px;line-height:1.5;font-size:16px}img{max-width:100%;vertical-align:middle}</style>
${await view('dark')}${await view('light')}</html>`);
console.log('preview.html written.');
