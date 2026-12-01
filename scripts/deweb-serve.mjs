// Local stand-in for the TapeKit gateway: serves a DeWEB site straight out of SiteRegistry on the fork,
// so the uploaded build can be opened and checked before any mainnet upload.
import http from 'node:http';
import { Contract } from 'ethers';
import { ABIS, X, provider, loadDeploy } from './lib.mjs';

const d = loadDeploy();
const reg = new Contract(X.registry, ABIS.registry, provider);
const port = Number(process.env.PORT || 4180);
http.createServer(async (req, res) => {
  let path = new URL(req.url, 'http://x').pathname;
  if (path === '/') path = '/index.html';
  try {
    let [size, type] = await reg.fileInfo(d.site.container, path);
    if (!size) { path = '/index.html'; [size, type] = await reg.fileInfo(d.site.container, path); }
    const body = Buffer.from((await reg.read(d.site.container, path)).slice(2), 'hex');
    res.writeHead(200, { 'content-type': type, 'x-deweb-source': `${d.site.name} ${path}` });
    res.end(body);
  } catch (e) { res.writeHead(404); res.end('not found'); }
}).listen(port, () => console.log(`serving ${d.site.name} from chain on :${port}`));
