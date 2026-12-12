// Webpack emits static/css; Turbopack emits CSS chunks. Use actual build styles
// in either mode. Isolated component pages have no static font server; the
// production-route browser suite checks the actual fonts and typography.
const fs=require('node:fs'),path=require('node:path');
module.exports=function compiledAdminCss(){const dirs=['.next/static/css','.next/static/chunks'];const files=dirs.flatMap(d=>fs.existsSync(d)?fs.readdirSync(d).filter(f=>f.endsWith('.css')).map(f=>path.join(d,f)):[]);if(!files.length)throw Error('Build CSS required for isolated Admin browser checks');return files.map(f=>fs.readFileSync(f,'utf8').replace(/@font-face\s*\{[^}]*\}/g,'')).join('\n');};
