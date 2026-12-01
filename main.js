const { Actor } = require('apify');

Actor.main(async () => {
    const input = (await Actor.getInput()) || {};
    const query = input.query || 'weather';
    const clickShare = input.clickShare !== false;

    const proxy = await Actor.createProxyConfiguration({ groups: ['RESIDENTIAL'] });
    const proxyUrl = proxy ? await proxy.newUrl() : undefined;

    const browser = await Actor.launchPuppeteer({ proxyUrl, launchOptions: { headless: true } });
    const page = await browser.newPage();
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36');

    const net = [];
    page.on('request', (r) => {
        const u = r.url();
        if (!/google\./.test(u)) return;
        if (!/share|shorten|kp|Sharing/i.test(u)) return;
        net.push({ method: r.method(), url: u.slice(0, 1200), post: (r.postData() || '').slice(0, 1200) });
    });

    const url = 'https://www.google.com/search?q=' + encodeURIComponent(query) + '&hl=en&gl=us';
    await page.goto(url, { waitUntil: 'networkidle2', timeout: 60000 });
    const title = await page.title();
    const blocked = /sorry|unusual traffic/i.test(await page.content());

    let shareLink = null;
    let steps = [];

    if (!blocked && clickShare) {
        // open the per-result "more options" menu
        const opened = await page.evaluate(() => {
            const cand = [...document.querySelectorAll('[aria-label],[role="button"],div[jsname]')]
                .filter((el) => /more options|about this result|more/i.test(el.getAttribute('aria-label') || ''))
                .filter((el) => el.getBoundingClientRect().width > 0);
            if (!cand.length) return false;
            cand[0].click();
            return true;
        });
        steps.push('menu:' + opened);
        await new Promise((r) => setTimeout(r, 1200));

        const shared = await page.evaluate(() => {
            const items = [...document.querySelectorAll('[role="menuitem"],div[jsname],a,span')]
                .filter((el) => /^share/i.test((el.innerText || '').trim()));
            if (!items.length) return false;
            items[0].click();
            return true;
        });
        steps.push('share:' + shared);
        await new Promise((r) => setTimeout(r, 2500));

        shareLink = await page.evaluate(() => {
            const t = document.body.innerText || '';
            const m = t.match(/https?:\/\/share\.google\/[A-Za-z0-9_\-]+/);
            if (m) return m[0];
            const a = [...document.querySelectorAll('a[href*="share.google"]')][0];
            return a ? a.href : null;
        });

        if (!shareLink) {
            const perf = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /share|shorten|kp|Sharing/i.test(n)).slice(0, 20));
            steps.push('perf:' + perf.length);
            for (const p of perf) net.push({ method: 'PERF', url: p.slice(0, 1200), post: '' });
        }
    }

    await Actor.pushData({ title, blocked, shareLink, steps, net: net.slice(0, 40) });
    await browser.close();
});
