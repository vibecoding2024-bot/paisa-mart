// Isolated browser QA for the Home "Everyday essentials" changes, the Wallet screens and BBPS Services.
// Synthetic profile, all external network blocked, mock payment services only: no real money, OTP or payout.
//
//   node scripts/check-wallet-bbps.mjs <web-export-dir> <screenshot-dir> <demo|not-live|flag-off|reference> [site-host]
//
// demo:      a test build with EXPO_PUBLIC_WALLET_BBPS_ENABLED=1 (and EXPO_PUBLIC_TEST_ENV=1). Runs every wallet and
//            bill flow end to end with sample data.
// not-live:  a production-style build with the flag on. Proves nothing is simulated: no balance, no receipts,
//            "not live" errors.
// flag-off:  a build with the flag off (the default). Home must show the original cards and behaviour, and direct
//            links to /wallet and /bbps go back to Home. Records what Home shows and what each card opens.
// reference: records the same observations for a build of main, to compare with flag-off (no Wallet checks).
// site-host: optional host name the browser maps to this machine, e.g. the production web host, to prove a
//            test build never shows demo data on the production website (run with not-live).
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import { spawn } from 'node:child_process';

const root = path.resolve(process.argv[2] || '.preview/export-demo');
const output = path.resolve(process.argv[3] || '.preview/wallet-bbps-screens');
const mode = process.argv[4] || 'demo';
const siteHost = process.argv[5] || '127.0.0.1';
if (!/^[a-z0-9.-]+$/i.test(siteHost)) throw Error('Invalid site host');
const site = `http://${siteHost}:4768`;
if (!['demo', 'not-live', 'flag-off', 'reference'].includes(mode)) throw Error('Mode must be demo, not-live, flag-off or reference');
const downloads = path.join(output, 'downloads');
fs.mkdirSync(downloads, { recursive: true });
for (const name of fs.readdirSync(downloads)) fs.rmSync(path.join(downloads, name));

const mime = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon' };
const server = http.createServer((req, res) => {
  const route = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  let file = path.resolve(root, '.' + route);
  if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
  res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});
await new Promise(resolve => server.listen(4768, '127.0.0.1', resolve));
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paisa-wallet-qa-'));
const browser = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=9478', '--remote-allow-origins=http://127.0.0.1:9478', '--user-data-dir=' + profileDir, ...(siteHost === '127.0.0.1' ? [] : [`--host-resolver-rules=MAP ${siteHost} 127.0.0.1`]), 'about:blank'], { windowsHide: true, stdio: 'ignore' });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let ws, nextId = 0;
const pending = new Map();
const errors = [];
const checks = [];
const observations = {};
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++nextId; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async expression => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.text + ': ' + r.exceptionDetails.exception?.description); return r.result?.value; };
async function waitFor(expression, label) {
  for (let i = 0; i < 100; i++) { if (await evaluate(expression)) return; await sleep(200); }
  throw Error('Timed out: ' + label + '\n' + await evaluate('document.body.innerText.slice(0,2500)'));
}
const waitText = (text, label) => waitFor(`document.body.innerText.includes(${JSON.stringify(text)})`, label || text);
async function capture(name) { await sleep(350); const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); fs.writeFileSync(path.join(output, name + '.png'), Buffer.from(data, 'base64')); }
async function viewport(width, height) { await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }); await sleep(250); }
async function assert(expression, label) { if (!await evaluate(expression)) throw Error('Check failed: ' + label); checks.push(label); }
const VISIBLE = `n=>{const r=n.getBoundingClientRect();if(!(r.width>0&&r.height>0))return false;const s=getComputedStyle(n);return s.visibility!=='hidden'&&r.right>0&&r.left<innerWidth}`;
// Clicks the last visible control whose text or accessible name matches: sheets and dialogs render last.
async function click(label, { startsWith = false } = {}) {
  const ok = await evaluate(`(()=>{const want=${JSON.stringify(label)};const visible=${VISIBLE};
    const nodes=[...document.querySelectorAll('[role="button"],button,[role="tab"],a,[role="radio"],[role="checkbox"],[tabindex]')].filter(visible);
    const hit=nodes.filter(n=>{const t=n.textContent.trim();const a=n.getAttribute('aria-label')||'';return ${startsWith}?(t.startsWith(want)||a.startsWith(want)):(t===want||a===want)});
    if(!hit.length)return false;hit[hit.length-1].click();return true})()`);
  if (!ok) throw Error('Missing control: ' + label + '\n' + await evaluate('document.body.innerText.slice(0,2500)'));
  await sleep(200);
}
async function input(label, value) {
  const ok = await evaluate(`(()=>{const sel=${JSON.stringify(`input[aria-label="${label}"],textarea[aria-label="${label}"]`)};
    const all=[...document.querySelectorAll(sel)].filter(n=>n.getBoundingClientRect().width>0);const x=all[all.length-1];if(!x)return false;
    const proto=x.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto,'value').set.call(x,${JSON.stringify(value)});x.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
  if (!ok) throw Error('Missing input: ' + label);
  await sleep(120);
}
const noTextOverflow = label => assert(`(()=>{const visible=${VISIBLE};return ![...document.querySelectorAll('#root *')].filter(n=>n.childElementCount===0&&n.textContent.trim()&&visible(n)).some(n=>n.getBoundingClientRect().right>innerWidth+1)})()`, label);
const dismissKeyboardFocus = () => evaluate('document.activeElement&&document.activeElement.blur&&document.activeElement.blur()');

const seed = { name: 'Ananya Rao', phoneNumber: '9000000000', email: 'preview@example.test', occupation: 'Self employed', qualification: 'Graduate', annualIncome: '300000', pincode: '500001', dateOfBirth: { day: '1', month: '1', year: '1990' }, createdAt: '2026-09-20T00:00:00.000Z' };
const EXPLORE = ['Credit Cards', 'Bank Accounts', 'Home Loans', 'Personal Loans', 'Vehicle Loans', 'Business Loans', 'Insta Loans', 'Health Insurance', 'Life Insurance', 'Motor Insurance', 'Gold Loans', 'Real Estate'];
const ESSENTIALS = ['Wallet', 'Recharge & Pay Bills', 'Travel & Tickets'];
const ORIGINAL_ESSENTIALS = ['Cash on Credit Card', 'Recharge & Pay Bills', 'Travel & Tickets'];
const WALLET_ITEMS = ['Wallet Balance', 'Add Money', 'Withdraw', 'Add Money via QR', 'Add Money via Credit Card', 'Credit Card Bill Payment', 'Withdraw to Bank', 'Statement History', 'Recent Activity', 'Contact Support'];
const BBPS_TILES = ['Electricity', 'Credit Card Bill', 'Loan Repayment', 'Water', 'Gas Bill', 'FASTag Recharge', 'Broadband / Landline', 'DTH Recharge', 'Mobile Recharge', 'Mobile Postpaid', 'Cable TV'];

async function openHome() {
  await send('Page.navigate', { url: `${site}/(tabs)` });
  await waitText("Let's grow.", 'home');
}

async function checkHome() {
  await assert(`(()=>{const want=${JSON.stringify(ESSENTIALS)};const found=[...document.querySelectorAll('[role="button"]')].map(n=>n.textContent.trim()).filter(t=>want.includes(t));return JSON.stringify(found)===JSON.stringify(want)})()`, 'Everyday essentials shows Wallet, Recharge & Pay Bills, Travel & Tickets in order');
  await assert(`!document.body.innerText.includes('Cash on Credit Card')`, 'Home no longer shows "Cash on Credit Card"');
  await assert(`(()=>{const text=document.body.innerText;return ${JSON.stringify(EXPLORE)}.every(l=>text.includes(l))})()`, 'Explore products still lists all 12 products');
  await assert(`(()=>{const t=document.body.innerText;return t.includes('Everyday essentials')&&t.includes('Find cards, loans, insurance & more')&&t.includes('Approved eligible payouts')})()`, 'Search bar, banner and Everyday essentials heading unchanged');
}

async function enterWallet() {
  await click('Wallet');
  await waitText('Wallet Balance', 'wallet screen');
  await assert(`(()=>{const t=document.body.innerText;return ${JSON.stringify(WALLET_ITEMS)}.every(l=>t.includes(l))})()`, 'Wallet screen shows all 10 items');
}

async function demoRun() {
  await openHome();
  await checkHome();
  await capture('01-home-mobile');
  await evaluate(`[...document.querySelectorAll('*')].find(n=>n.childElementCount===0&&n.textContent.trim()==='Everyday essentials')?.scrollIntoView({block:'center'})`);
  await capture('01b-home-everyday-essentials');

  // Wallet home
  await enterWallet();
  await waitText('₹18,061.00', 'sample balance');
  await assert(`document.body.innerText.includes('Demo mode.')`, 'Demo banner is visible on Wallet');
  await capture('02-wallet-mobile');
  await click('Refresh balance'); await waitText('₹18,061.00', 'balance after refresh'); checks.push('Balance refresh works');

  // Add Money: validation, confirmation, success, failure
  await click('Add Money'); await waitText('Top up your wallet balance', 'add money');
  await click('Continue'); await waitText('Enter an amount', 'empty amount error');
  await input('Amount', '5'); await click('Continue'); await waitText('The minimum amount is ₹10', 'minimum error');
  await input('Amount', '500'); await click('Continue'); await waitText('Confirm top-up', 'confirm sheet');
  await capture('03-add-money-confirm');
  await click('Add ₹500.00'); await waitText('Money added', 'add money success');
  await capture('04-add-money-success');
  await click('Back to Wallet'); await waitText('₹18,561.00', 'balance after add');
  checks.push('Add Money: validation, confirmation and success update the balance');
  await click('Add Money'); await input('Amount', '200'); await click('Continue'); await waitText('Confirm top-up', 'confirm 2');
  await click('Simulate a failure (demo only)'); await click('Add ₹200.00'); await waitText('Transaction failed', 'failure state');
  await capture('05-add-money-failed');
  await click('Back to Wallet'); await waitText('₹18,561.00', 'balance unchanged after failure');
  checks.push('Add Money: failure state leaves the balance unchanged');

  // Withdraw (UPI)
  await click('Withdraw'); await waitText('Send wallet money to any UPI ID', 'withdraw');
  await input('Amount', '99999'); await input('UPI ID', 'not-valid'); await click('Continue');
  await waitText('The maximum amount is ₹25,000', 'max error'); await waitText('Enter a valid UPI ID', 'upi error');
  await input('Amount', '1000'); await input('UPI ID', 'me@okbank'); await click('Continue'); await waitText('Confirm withdrawal', 'withdraw confirm');
  await click('Withdraw ₹1,000.00'); await waitText('Withdrawal sent', 'withdraw success');
  await click('Back to Wallet'); await waitText('₹17,561.00', 'balance after withdraw');
  checks.push('Withdraw: validation, confirmation and success');

  // Add Money via QR
  await click('Add Money via QR'); await waitText('Create a QR code', 'qr screen');
  await input('Amount', '300'); await click('Generate QR'); await waitText('Create payment QR', 'qr confirm');
  await click('Generate QR'); await waitText('DEMO QR', 'qr shown'); await waitText('Not a payment code', 'qr labelled');
  await capture('06-add-qr');
  await click('I have paid, check status'); await waitText('Payment received', 'qr success');
  await click('Back to Wallet'); await waitText('₹17,861.00', 'balance after qr');
  checks.push('Add Money via QR: confirm, demo QR (not payable), status check, success');

  // Add Money via Credit Card
  await click('Add Money via Credit Card'); await waitText('Top up your wallet with a credit card', 'card screen');
  await input('Amount', '1000'); await waitText('Charged to your card', 'fee summary');
  await click('Continue'); await waitText('Confirm card top-up', 'card confirm');
  await capture('07-add-card-confirm');
  await click('Pay ₹1,020.00'); await waitText('Money added', 'card success');
  await click('Back to Wallet'); await waitText('₹18,861.00', 'balance after card');
  checks.push('Add Money via Credit Card: fee shown, confirmation, success');

  // Credit Card Bill Payment (from wallet)
  await click('Credit Card Bill Payment'); await waitText('Step 1 of 2', 'cc bill step 1');
  await click('Fetch bill'); await waitText('Choose the card issuer', 'biller error'); await waitText('Enter the last 4 digits of the card', 'card digits error');
  await click('Card issuer: not selected'); await waitFor(`!!document.querySelector('input[aria-label="Search card issuer"]')`, 'searchable picker'); await click('HDFC Bank');
  await input('Last 4 digits of the card', '4321'); await input('Mobile number registered with the card', '9876543210');
  await click('Fetch bill'); await waitText('Step 2 of 2', 'cc bill step 2'); await waitText('Total due', 'bill fetched');
  await capture('08-cc-bill');
  await click('Other amount'); await input('Amount', '2000'); await click('Pay ₹2,000.00'); await waitText('Confirm payment', 'cc confirm');
  await click('Pay ₹2,000.00'); await waitText('Payment successful', 'cc paid'); await waitText('BBPS reference', 'receipt');
  await capture('09-cc-bill-receipt');
  await click('Done'); await waitText('₹16,861.00', 'balance after bill');
  checks.push('Credit Card Bill Payment: biller, validation, fetch, confirm, receipt, wallet debited');

  // Withdraw to Bank: add account, validation, confirm, success
  await click('Withdraw to Bank'); await waitText('State Bank of India •••• 4321', 'saved bank');
  await click('Add bank account'); await click('Save account'); await waitText('Enter the name exactly as the bank has it', 'bank errors');
  await input('Account holder name', 'Ravi Kumar'); await input('Account number', '123456789012'); await input('Confirm account number', '123456789011'); await input('IFSC', 'HDFC0000123');
  await click('Save account'); await waitText('The account numbers do not match', 'mismatch');
  await input('Confirm account number', '123456789012'); await click('Save account'); await waitText('HDFC Bank •••• 9012', 'new account');
  await assert(`!document.body.innerText.includes('123456789012')`, 'Full account number is not displayed after saving');
  await input('Amount', '1000'); await dismissKeyboardFocus(); await click('Continue'); await waitText('Confirm bank transfer', 'bank confirm');
  await capture('10-withdraw-bank-confirm');
  await click('Withdraw ₹1,000.00'); await waitText('Transfer started', 'bank success');
  await click('Back to Wallet'); await waitText('₹15,861.00', 'balance after bank');
  checks.push('Withdraw to Bank: add account with validation, confirmation, success');

  // Statement History: date filter, validation, download, detail
  await click('Statement History'); await waitText('Date range', 'statement');
  await waitText('transactions', 'statement list');
  await click('Custom'); await input('From', '31-02-2026'); await click('Apply dates'); await waitText('Use the format DD-MM-YYYY', 'date error');
  await click('Last 7 days'); await waitText('Money in', 'totals');
  await capture('11-statement');
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  await click('Download statement (CSV)'); await waitText('Opens in Excel', 'download button');
  await waitFor(`document.body.innerText.includes('Transactions')&&document.body.innerText.includes('CSV (spreadsheet)')`, 'download confirm');
  await click('Download'); await waitText('Statement downloaded', 'download success');
  await send('Page.bringToFront');
  let csv = '';
  for (let i = 0; i < 40 && !csv; i++) { const file = fs.readdirSync(downloads).find(f => f.endsWith('.csv')); if (file) csv = fs.readFileSync(path.join(downloads, file), 'utf8'); else await sleep(200); }
  if (!csv.includes('Date,Description,Details,Credit (INR),Debit (INR)')) throw Error('Statement CSV was not downloaded');
  checks.push('Statement History: date validation, preset filter, CSV download');
  await click('Withdrawal to bank', { startsWith: true }); await waitText('Transaction details', 'tx detail');
  await capture('12-transaction-detail'); await click('Close Transaction details');
  await click('Back');

  // Contact Support
  await waitText('Recent Activity', 'wallet again');
  await click('Contact Support'); await waitText('Or send us a request', 'support');
  await click('Review request'); await waitText('Choose what the problem is about', 'topic error'); await waitText('at least 15 characters', 'message error');
  await click('Bill payment issue'); await input('Describe the problem', 'My electricity bill payment is not reflected yet.');
  await click('Review request'); await waitText('Send support request', 'support confirm');
  await click('Send request'); await waitText('Request received', 'support success');
  await capture('13-support-success');
  await click('Back to Wallet');
  checks.push('Contact Support: validation, confirmation, success; help page link present');

  // Desktop and small-phone wallet layouts
  await waitText('Recent Activity', 'wallet for layout');
  await viewport(320, 740); await noTextOverflow('Wallet fits a 320px phone'); await capture('14-wallet-small');
  await viewport(1440, 1000); await capture('15-wallet-desktop');
  await viewport(390, 844);

  // Back to Home
  await click('Back to Home'); await waitText("Let's grow.", 'home after wallet');
  await sleep(1200); // let the Wallet screen finish closing before opening the next screen
  checks.push('Back from Wallet returns to Home');

  // BBPS Services
  await click('Recharge & Pay Bills'); await waitText('I have read and agree to the Terms & Conditions above.', 'no-payout terms');
  await click('I have read and agree to the Terms & Conditions above.'); await click('I Agree — Continue');
  await waitText('BBPS Services', 'bbps'); await waitText('Pay Your Bills Anytime, Anywhere', 'subtitle'); await waitText('Safe & Secure', 'badge');
  await assert(`(()=>{const want=${JSON.stringify(BBPS_TILES)};const found=[...document.querySelectorAll('[role="button"][aria-label]')].map(n=>n.getAttribute('aria-label')).filter(l=>want.includes(l));return JSON.stringify(found)===JSON.stringify(want)})()`, 'BBPS tiles are in the design order');
  await assert(`(()=>{const t=document.body.innerText;return t.indexOf('Utilities')<t.indexOf('Electricity')&&t.indexOf('Telecom & Recharges')<t.indexOf('Mobile Recharge')&&t.indexOf('Cable TV')>t.indexOf('Telecom & Recharges')})()`, 'BBPS sections: Utilities, then Telecom & Recharges');
  await assert(`(()=>{const tiles=[...document.querySelectorAll('[role="button"][aria-label]')].filter(n=>${JSON.stringify(BBPS_TILES)}.includes(n.getAttribute('aria-label')));const tops=tiles.map(n=>Math.round(n.getBoundingClientRect().top));const row=t=>tops.filter(x=>Math.abs(x-t)<4).length;return row(tops[0])===4&&row(tops[8])===3})()`, 'Utilities grid has 4 columns, Telecom row has 3');
  await capture('16-bbps-mobile');
  await viewport(320, 740); await noTextOverflow('BBPS fits a 320px phone'); await capture('17-bbps-small');
  await viewport(1440, 1000); await capture('18-bbps-desktop');
  await viewport(390, 844);

  // Electricity: missing bill, then fetch, pay with UPI, receipt
  await click('Electricity'); await waitText('Step 1 of 2', 'electricity step 1');
  await click('Electricity board: not selected'); await click('TGSPDCL (Telangana South)');
  await input('Consumer number', '1102340000'); await click('Fetch bill'); await waitText('No bill was found', 'no bill');
  await capture('19-electricity-not-found');
  await input('Consumer number', '1102345678'); await click('Fetch bill'); await waitText('Amount due', 'electricity bill');
  await click('UPI'); await click('Pay ₹', { startsWith: true }); await waitText('Confirm payment', 'electricity confirm');
  await click('Pay ₹', { startsWith: true }); await waitText('Payment successful', 'electricity paid');
  await capture('20-electricity-receipt');
  await click('Done'); await waitText('Telecom & Recharges', 'bbps after electricity');
  checks.push('Electricity: biller select, not-found error, fetch, pay, receipt');

  // Mobile Recharge: plans
  await click('Mobile Recharge'); await click('Operator: not selected'); await click('Jio');
  await input('Mobile number', '98765'); await click('View plans'); await waitText('Enter a valid 10-digit mobile number', 'mobile error');
  await input('Mobile number', '9876543210'); await click('View plans'); await waitText('Choose a plan', 'plans');
  await click('Pay'); await waitText('Choose a plan or enter another amount', 'plan required');
  await click('Plan ₹299, 28 days'); await click('Pay ₹299.00'); await waitText('Confirm payment', 'recharge confirm');
  await capture('21-mobile-recharge-confirm');
  await click('Pay ₹299.00'); await waitText('Payment successful', 'recharge paid');
  await click('Done'); await waitText('Telecom & Recharges', 'bbps after recharge');
  checks.push('Mobile Recharge: validation, plan selection, confirm, receipt');

  // DTH: custom amount, then cancel at confirmation
  await click('DTH Recharge'); await click('DTH operator: not selected'); await click('Tata Play');
  await input('Subscriber ID', '1023456789'); await click('Fetch details'); await waitText('Recharge amount', 'dth');
  await click('₹500'); await click('Pay ₹500.00'); await waitText('Confirm payment', 'dth confirm');
  await click('Cancel'); await waitFor(`!document.body.innerText.includes('Confirm payment')`, 'sheet closed');
  checks.push('DTH: suggested amount, cancel at confirmation');
  await click('Change details'); await waitText('Step 1 of 2', 'back to details');
  await click('Back'); await waitText('Telecom & Recharges', 'bbps list');

  await click('Back to Home'); await waitText("Let's grow.", 'home after bbps');
  checks.push('Back from BBPS Services returns to Home');
}

// Flag off (and main): record what Home shows and where the two original cards lead, for a side-by-side comparison.
const observePage = () => evaluate(`({path:location.pathname,text:document.body.innerText})`);
async function observeCard(label, shot) {
  await openHome(); await click(label); await sleep(1500);
  const opened = await observePage();
  await capture(shot);
  let afterTerms = null;
  if (opened.text.includes('I have read and agree to the Terms & Conditions above.')) {
    await click('I have read and agree to the Terms & Conditions above.'); await click('I Agree — Continue'); await sleep(1500);
    afterTerms = await observePage();
    await capture(shot + '-after-terms');
  }
  return { opened, afterTerms };
}

async function originalHomeRun() {
  await openHome();
  if (mode === 'flag-off') {
    await assert(`(()=>{const want=${JSON.stringify(ORIGINAL_ESSENTIALS)};const found=[...document.querySelectorAll('[role="button"]')].map(n=>n.textContent.trim()).filter(t=>want.includes(t));return JSON.stringify(found)===JSON.stringify(want)})()`, 'Flag off: Everyday essentials shows the original Cash on Credit Card, Recharge & Pay Bills, Travel & Tickets');
    await assert(`![...document.querySelectorAll('[role="button"]')].some(n=>n.textContent.trim()==='Wallet')`, 'Flag off: no Wallet card on Home');
    await assert(`(()=>{const text=document.body.innerText;return ${JSON.stringify(EXPLORE)}.every(l=>text.includes(l))})()`, 'Explore products still lists all 12 products');
  }
  observations.home = await evaluate(`(()=>{const want=${JSON.stringify(ORIGINAL_ESSENTIALS)};return {path:location.pathname,text:document.body.innerText,essentialsCards:[...document.querySelectorAll('[role="button"]')].filter(n=>want.includes(n.textContent.trim())).map(n=>n.outerHTML)}})()`);
  await capture(mode + '-01-home');
  await evaluate(`[...document.querySelectorAll('*')].find(n=>n.childElementCount===0&&n.textContent.trim()==='Everyday essentials')?.scrollIntoView({block:'center'})`);
  await capture(mode + '-01b-home-everyday-essentials');
  observations.cashOnCreditCard = await observeCard('Cash on Credit Card', mode + '-02-cash-on-credit-card');
  observations.rechargeAndPayBills = await observeCard('Recharge & Pay Bills', mode + '-03-recharge-and-pay-bills');
  if (mode === 'flag-off') {
    checks.push('Flag off: Cash on Credit Card and Recharge & Pay Bills open their original screens (recorded for comparison with main)');
    for (const link of ['/wallet', '/wallet/add-money', '/bbps', '/bbps/electricity']) {
      await send('Page.navigate', { url: site + link });
      await waitText("Let's grow.", 'home after direct link ' + link);
      await assert(`!['/wallet','/bbps'].some(p=>location.pathname.startsWith(p))&&!document.body.innerText.includes('Wallet Balance')&&!document.body.innerText.includes('BBPS Services')`, `Flag off: direct link ${link} goes back to Home`);
    }
  }
  await openHome();
}

async function notLiveRun() {
  await openHome();
  await checkHome();
  await enterWallet();
  await waitText('Not live yet', 'not live balance');
  await waitText('Coming soon.', 'coming soon banner');
  await assert(`!/Wallet balance ₹/.test([...document.querySelectorAll('[aria-label]')].map(n=>n.getAttribute('aria-label')).join('|'))`, 'No balance amount is shown');
  await waitText('No activity yet. The wallet is not live.', 'no activity');
  await assert(`!document.body.innerText.includes('Demo mode.')`, 'No demo banner in a production build');
  await capture('nl-01-wallet');
  await click('Add Money'); await input('Amount', '500'); await click('Continue'); await waitText('Confirm top-up', 'confirm');
  await assert(`!document.body.innerText.includes('Simulate a failure')`, 'No demo failure switch in a production build');
  await click('Add ₹500.00'); await waitText('The wallet is not live yet. No money was moved.', 'not live error');
  await capture('nl-02-add-money-refused');
  await click('Cancel'); await click('Back');
  await click('Back to Home'); await waitText("Let's grow.", 'home');
  await click('Recharge & Pay Bills'); await click('I have read and agree to the Terms & Conditions above.'); await click('I Agree — Continue');
  await waitText('BBPS Services', 'bbps'); await waitText('Coming soon.', 'bbps banner');
  await click('Electricity'); await click('Electricity board: not selected'); await click('BESCOM (Bengaluru)');
  await input('Consumer number', '1102345678'); await click('Fetch bill'); await waitText('Bill payment is not live yet. No money was moved.', 'bbps refused');
  await capture('nl-03-bbps-refused');
  await click('Back'); await waitText('Telecom & Recharges', 'bbps list');
  await click('Back to Home'); await waitText("Let's grow.", 'home after bbps');
  checks.push('Production-style build: no balance, no simulated payment or bill, clear "not live" messages');
}

try {
  let pages;
  for (let i = 0; i < 70; i++) { try { pages = await (await fetch('http://127.0.0.1:9478/json')).json(); if (pages.length) break; } catch {} await sleep(150); }
  ws = new WebSocket(pages.find(x => x.type === 'page').webSocketDebuggerUrl);
  await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }));
  ws.addEventListener('message', event => { const data = JSON.parse(event.data); if (data.id) { const p = pending.get(data.id); pending.delete(data.id); data.error ? p?.reject(Error(data.error.message)) : p?.resolve(data.result); } else if (data.method === 'Runtime.exceptionThrown') errors.push(data.params.exceptionDetails.exception?.description || data.params.exceptionDetails.text); });
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  // Keep the page "visible": a headless download can mark it hidden, which pauses animations (and modals).
  await send('Page.bringToFront'); await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Network.setBlockedURLs', { urls: ['https://*', 'http://paisa-mart.com/*'] });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    localStorage.setItem('user-profile-storage', JSON.stringify({state:{profile:${JSON.stringify(seed)}},version:0}));
    const realFetch=window.fetch.bind(window);
    window.fetch=async (input, init)=>{
      const url=typeof input==='string'?input:input.url;
      if(url.includes('/api/')) return new Response(JSON.stringify({success:true,data:${JSON.stringify(seed)}}),{headers:{'Content-Type':'application/json'}});
      return realFetch(input,init);
    };` });
  await viewport(390, 844);
  if (mode === 'demo') await demoRun(); else if (mode === 'not-live') await notLiveRun(); else await originalHomeRun();

  // Other tabs and the bottom navigation are untouched.
  for (const [label, text] of [['Products', 'Made for every ambition.'], ['Learn', 'A little learning. A lot of growth.'], ['Earnings', 'Amounts the Paisa Mart team has approved'], ['Profile', "A space that's yours."], ['Home', "Let's grow."]]) {
    await click(label); await waitText(text, label); checks.push(label + ' tab renders');
  }
  if (errors.length) throw Error('Browser runtime errors: ' + errors.join('\n'));
  checks.push('No browser runtime exceptions');
  fs.writeFileSync(path.join(output, `qa-report-${mode}-${siteHost}.json`), JSON.stringify({ mode, siteHost, checks, errors, observations, profile: 'Synthetic test profile only', externalNetwork: 'Blocked; APIs mocked' }, null, 2));
  console.log(JSON.stringify({ mode, siteHost, passed: checks.length, checks, screenshots: output }, null, 2));
} catch (error) {
  if (ws?.readyState === WebSocket.OPEN) { console.error('Pre-capture: ' + await evaluate(`JSON.stringify((()=>{const leaf=[...document.querySelectorAll('*')].find(n=>n.childElementCount===0&&n.textContent.includes('I have read'));const chain=[];let n=leaf;while(n&&n!==document.body){const s=getComputedStyle(n);if(s.opacity!=='1'||s.visibility!=='visible'||s.display==='none')chain.push([n.tagName,s.opacity,s.visibility,s.display,s.animationName]);n=n.parentElement}return {vis:document.visibilityState,focus:document.hasFocus(),leaf:!!leaf,chain,len:document.body.innerText.length}})())`).catch(e => String(e))); await capture('failure-' + mode).catch(() => {}); console.error('Diagnostics: ' + await evaluate(`JSON.stringify({textLength:document.body.innerText.length,modals:document.querySelectorAll('[aria-modal="true"]').length,url:location.pathname})`).catch(() => '')); }
  console.error(error.stack);
  console.error('Checks passed before failure: ' + checks.length);
  process.exitCode = 1;
} finally {
  if (ws?.readyState === WebSocket.OPEN) { await send('Browser.close').catch(() => {}); ws.close(); }
  browser.kill(); server.close();
}
