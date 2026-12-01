import { readFileSync, writeFileSync, existsSync, mkdirSync, chmodSync } from 'node:fs';
import { Contract, JsonRpcProvider, Wallet, id as topicId, zeroPadValue, keccak256, AbiCoder, toBeHex } from 'ethers';

export const ROOT = new URL('..', import.meta.url).pathname;
export const RPC = process.env.RPC_URL || 'http://127.0.0.1:8546';
export const X = {
  factory: '0x1f09DAeFA827f02CBb40967cc91b259763760761',
  opener: '0x536adD8F30f03b69f6fbF29d425A816A0dC50106',
  registry: '0xd6EFb7adCc9c83dC4924Ad56f6a8E4e969b9ADB6',
  usdc: '0x74b7F16337b8972027F6196A17a631aC6dE26d22',
  usdt: '0x1E4a5963aBFD975d8c9021ce480b42188849D41d',
  usdt0: '0x779Ded0c9e1022225f8E0630b35a9b54bE713736',
};
export const ABIS = {
  factory: ['function createCPU(string,string,string,uint256,uint256) returns (address,address)', 'function cpuCount() view returns (uint256)', 'function bem() view returns (address)', 'function deployFee() view returns (uint256)'],
  erc20: ['function approve(address,uint256) returns (bool)', 'function transfer(address,uint256) returns (bool)', 'function balanceOf(address) view returns (uint256)', 'function decimals() view returns (uint8)', 'event Transfer(address indexed from, address indexed to, uint256 value)'],
  transistors: ['function mint(uint256,uint256) payable', 'function balanceOf(address,uint256) view returns (uint256)'],
  circuits: ['function tapeout(bytes,uint32,uint32) payable returns (uint256)', 'function TAPEOUT_FEE() view returns (uint256)', 'event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)'],
  opener: ['function open(address,uint256) payable', 'function accountOf(address,uint256) view returns (address)', 'function FEE() view returns (uint256)', 'function isOpened(address,uint256) view returns (bool)'],
  registry: ['function putFile(address,string,string,bytes32,bytes)', 'function appendChunk(address,string,uint256,bytes)', 'function setFallback(address,string)', 'function fileInfo(address,string) view returns (uint32,string,bytes32,uint40,uint256)', 'function read(address,string) view returns (bytes)', 'function paths(address) view returns (string[])'],
};

export const provider = new JsonRpcProvider(RPC, undefined, { staticNetwork: true, cacheTimeout: -1 });
export const signer = (i) => provider.getSigner(i); // anvil dev accounts, fork only
export const deployPath = `${ROOT}.fork/deploy.json`;
export const loadDeploy = () => JSON.parse(readFileSync(deployPath, 'utf8'));
export const saveDeploy = (d) => { mkdirSync(`${ROOT}.fork`, { recursive: true }); writeFileSync(deployPath, JSON.stringify(d, null, 2)); };

export function artifact(name) {
  return JSON.parse(readFileSync(`${ROOT}contracts/out/${name}.sol/${name}.json`, 'utf8'));
}

/** Fork-only: create the verifier key once, chmod 600, never printed. */
export function verifierAddress() {
  const p = `${ROOT}.fork/verifier.key`;
  if (!existsSync(p)) { mkdirSync(`${ROOT}.fork`, { recursive: true }); writeFileSync(p, Wallet.createRandom().privateKey); chmodSync(p, 0o600); }
  return new Wallet(readFileSync(p, 'utf8').trim()).address;
}

/** Fork-only: write an ERC-20 balance directly into storage (like forge's deal). Tries the usual mapping slots. */
export async function fundFromHolder(token, to, amount) {
  const t = new Contract(token, ABIS.erc20, provider);
  const want = (await t.balanceOf(to)) + amount;
  for (let slot = 0; slot < 60; slot++) {
    const key = keccak256(AbiCoder.defaultAbiCoder().encode(['address', 'uint256'], [to, slot]));
    const prev = await provider.getStorage(token, key);
    await provider.send('anvil_setStorageAt', [token, key, zeroPadValue(toBeHex(want), 32)]);
    if ((await t.balanceOf(to)) === want) return slot;
    await provider.send('anvil_setStorageAt', [token, key, prev]);
  }
  throw new Error(`could not find balance slot for ${token}`);
}

export async function tapeoutCircuit(owner, transistors, circuits) {
  const c = new Contract(circuits, ABIS.circuits, owner);
  const rc = await (await c.tapeout('0x00000002000002', 1, 1, { value: await c.TAPEOUT_FEE() })).wait();
  const ev = rc.logs.find((l) => l.address.toLowerCase() === circuits.toLowerCase() && l.topics[0] === topicId('Transfer(address,address,uint256)') && l.topics.length === 4);
  return { id: BigInt(ev.topics[3]), tx: rc.hash };
}
