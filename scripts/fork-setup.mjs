// Deploys Nailpost on a local fork of X Layer mainnet: Nailpost processor, DealEscrow, NAND stock, test balances.
import { Contract, ContractFactory, parseUnits, parseEther } from 'ethers';
import { ABIS, X, RPC, provider, signer, artifact, saveDeploy, verifierAddress, fundFromHolder } from './lib.mjs';

const [owner, treasury, project, kol] = await Promise.all([0, 1, 2, 3].map(signer));
const factory = new Contract(X.factory, ABIS.factory, owner);
const bem = new Contract(await factory.bem(), ABIS.erc20, owner);

// 1. Nailpost's own TapeOut processor. Deploy fee is paid in BEM.
await fundFromHolder(await bem.getAddress(), owner.address, parseUnits('2', 8));
await (await bem.approve(X.factory, parseUnits('2', 8))).wait();
const [transistors, circuits] = await factory.createCPU.staticCall('Nailpost', 'NAIL', 'One circuit per paid post. Nailpost deal containers.', 210000, 0);
const cpuTx = await (await factory.createCPU('Nailpost', 'NAIL', 'One circuit per paid post. Nailpost deal containers.', 210000, 0)).wait();
const processorNumber = Number(await factory.cpuCount()) - 1;

// 2. DealEscrow. 2.5% platform fee on payouts, 0.01 OKB setup margin, 0.0013 OKB container release fee.
const art = artifact('DealEscrow');
const verifier = verifierAddress();
const esc = await new ContractFactory(art.abi, art.bytecode.object, owner).deploy(
  transistors, circuits, X.opener, X.registry, processorNumber, verifier, treasury.address, 250, parseEther('0.01'), 1300000000000000n);
await esc.waitForDeployment();
for (const t of [X.usdc, X.usdt, X.usdt0]) await (await esc.setToken(t, true)).wait();

// 3. Stock NAND gates (BEM) so each deal only pays OKB for tape-out and the container.
await (await bem.transfer(await esc.getAddress(), parseUnits('1', 8))).wait();
await (await esc.stockNand(await bem.getAddress(), 100)).wait();

// 4. Test balances: the project gets USDC, everyone gets OKB for gas.
await fundFromHolder(X.usdc, project.address, parseUnits('2000', 6));
for (const a of [project, kol]) await provider.send('anvil_setBalance', [a.address, '0x8AC7230489E80000']);

const d = {
  rpc: RPC, chainId: 196, escrow: await esc.getAddress(), processorNumber, transistors, circuits, bem: await bem.getAddress(),
  createCpuTx: cpuTx.hash, verifier, owner: owner.address, treasury: treasury.address, project: project.address, kol: kol.address,
  tokens: { USDC: X.usdc, USDT: X.usdt, USDT0: X.usdt0 }, registry: X.registry, opener: X.opener,
};
saveDeploy(d);
console.log(JSON.stringify({ ...d, nandStock: (await esc.nandStock()).toString(), setupFee1: (await esc.setupFee(1)).toString(), setupFee3: (await esc.setupFee(3)).toString() }, null, 2));
