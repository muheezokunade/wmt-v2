import base from '/tmp/p5/wt-t2/playwright.config';
const exe = process.env.PW_EXE;
export default { ...base, testDir: '/tmp/p5/wt-t2/e2e', use: { ...base.use, launchOptions: { executablePath: exe } } };
