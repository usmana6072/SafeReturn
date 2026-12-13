// Isolated browser harness: actual QA components, synthetic role context, no auth bypass route.
const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const bundles = new Map();
module.exports = function bundleQA(options = {}) {
  const cacheKey = JSON.stringify(options);
  if (bundles.has(cacheKey)) return bundles.get(cacheKey);
  const modules = [], ids = new Map();
  const inlineStyles = new Map();
  function add(file) {
    if (ids.has(file)) return ids.get(file);
    const id = modules.length; ids.set(file, id); modules.push('');
    let source = fs.readFileSync(file, 'utf8');
    if (path.basename(file) === 'admin-sidebar.tsx') {
      const logo = fs.readFileSync(path.resolve(__dirname, '../public/icon-192.png')).toString('base64');
      source = source.replace('"/icon-192.png"', '"data:image/png;base64,' + logo + '"');
    }
    if(file.endsWith('.json'))source='module.exports='+source+';module.exports.default=module.exports;';
    if (/\.tsx?$/.test(file)) source = ts.transpileModule(source, { fileName:file, compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 } }).outputText;
    source = source.replace(/require\(["']([^"']+)["']\)/g, (_, request) => {
      if (request.endsWith('.module.css')) {
        const css = fs.readFileSync(path.resolve(path.dirname(file),request),'utf8').replace(/^\uFEFF/, '');
        const names = Array.from(css.matchAll(/\.([a-zA-Z][\w-]*)/g), match => match[1]);
        const moduleName = path.basename(request, '.module.css');
        const prefix = {
          'admin-workspace': 'fixture-admin-',
          'admin-catalog-workspace': 'fixture-catalog-',
          'admin-management': 'fixture-management-',
          'admin-operations': 'fixture-operations-',
          'admin-templates': 'fixture-templates-',
        }[moduleName];
        const classes = Object.fromEntries(names.map(name => [name, prefix ? prefix + name : name === 'screen' ? (options.cssClass || 'qa-screen') : name]));
        if (prefix && !inlineStyles.has(moduleName)) inlineStyles.set(moduleName, css.replace(/\.([a-zA-Z][\w-]*)/g, (_, name) => '.' + classes[name]));
        return '({__esModule:true,default:'+JSON.stringify(classes)+'})';
      }
      if (request.endsWith('.css')) return '({})';
      if (request === './admin-shell' && !options.wrapperPath) return '({useAdminRole:()=>window.qaRole})';
      if (options.wrapperPath && request === 'next/navigation') return '({usePathname:()=>location.pathname,useSearchParams:()=>new URLSearchParams(location.search),useRouter:()=>({push:(href)=>location.assign(href),replace:(href)=>location.replace(href),refresh:()=>location.reload()})})';
      if (options.wrapperPath && (request.endsWith('/app/admin/actions') || request.endsWith('/app/auth/actions'))) return '({adminLanguage:async()=>{},logout:async()=>{}})';
      if (options.wrapperPath && request.endsWith('/app/customer-actions')) return '({customerLanguage:async()=>{}})';
      if (request === 'next/link') return '({__esModule:true,default:({children,href,prefetch,onNavigate,...props})=>requireReact.createElement("a",{href,...props},children)})';
      const directory = path.dirname(file);
      const local = request.startsWith(".")
        ? [".tsx", ".ts"].map(ext => path.resolve(directory, request + ext)).find(candidate => fs.existsSync(candidate))
        : undefined;
      const resolved = local || require.resolve(request, { paths: [directory] });
      return '__require(' + add(resolved) + ')';
    });
    modules[id] = 'function(module,exports,__require){' + source + '\n}';
    return id;
  }
  const react = add(require.resolve('react'));
  const dom = add(require.resolve('react-dom/client'));
  const qa = add(path.resolve(__dirname, options.componentPath || '../components/admin-qa.tsx'));
  const toast = add(path.resolve(__dirname, '../components/admin-toast.tsx'));
  const wrapper = options.wrapperPath ? add(path.resolve(__dirname, options.wrapperPath)) : undefined;
  const screen = 'requireReact.createElement(__require('+qa+')["'+(options.exportName || 'AdminQA')+'"], window.qaProps || {})';
  const content = wrapper === undefined ? screen : 'requireReact.createElement(__require('+wrapper+')["'+(options.wrapperExport || 'AdminShell')+'"],{security:window.qaSecurity,ur:window.qaUr||false},'+screen+')';
  const withFeedback = 'requireReact.createElement(__require('+toast+').AdminToastProvider,null,'+content+')';
  const isolatedAdmin = wrapper === undefined && path.basename(options.componentPath || 'admin-qa.tsx').startsWith('admin-');
  const tree = isolatedAdmin
    ? 'requireReact.createElement("div",{className:"fixture-admin-theme",lang:window.qaUr?"ur":"en",dir:window.qaUr?"rtl":"ltr"},'+withFeedback+')'
    : withFeedback;
  const server = options.hydrate ? add(require.resolve('react-dom/server.browser')) : undefined;
  const mount = server === undefined ? '__require('+dom+').createRoot(document.getElementById("root")).render('+tree+')' : '(function(){const root=document.getElementById("root"),tree='+tree+';window.qaHydrationErrors=[];root.innerHTML=__require('+server+').renderToString(tree);__require('+dom+').hydrateRoot(root,tree,{onRecoverableError:(error)=>window.qaHydrationErrors.push(error.message)});})()';
  const injectStyles = inlineStyles.size ? 'const style=document.createElement("style");style.textContent='+JSON.stringify([...inlineStyles.values()].join('\n'))+';document.head.append(style);' : '';
  const script = '(function(){'+injectStyles+'const process={env:{NODE_ENV:"development"}}, modules=['+modules.join(',')+'],cache={}; function __require(id){if(cache[id])return cache[id].exports;const m=cache[id]={exports:{}};modules[id](m,m.exports,__require);return m.exports;} const requireReact=__require('+react+'); window.mountQA=()=>'+mount+'; window.mountQA();})();';
  bundles.set(cacheKey, script);
  return script;
};
