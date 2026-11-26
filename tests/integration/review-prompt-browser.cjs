/* Real WordPress review notice coverage with controlled user meta in two isolated stores. */
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('../../.dev-tools/node_modules/playwright');

const root = path.resolve(__dirname, '../..');
const folder = path.join(root, '.dev-tools/review-prompt');
const screenshots = path.join(folder, 'screenshots');
const mode = process.argv[2];
assert(['upgrade', 'fresh', 'multisite', 'persist', 'screenshots'].includes(mode));
const port = mode === 'upgrade' || mode === 'persist' ? '38987' : '38988';
const origin = `http://127.0.0.1:${port}`;
const slug = 'advanced-dashboard-for-woocommerce';
const reviewURL = 'https://wordpress.org/support/plugin/advanced-dashboard-for-woocommerce/reviews/#new-post';
const widget = '#advanced-dashboard-admin-widget';
const prompt = `${widget} .adwc-review`;
const dashboard = '/wp-admin/index.php';
const nonceName = 'adwc_dismiss_review';
const age = 7 * 86400 + 10;
const password = 'adwc-local-review-only';
const project = `adwc-review-101-${port === '38987' ? 'cpt' : 'hpos'}`;
const compose = ['compose', '-f', 'tests/integration/compose.yaml', '-f', 'tests/integration/review-prompt-compose.yaml'];
function cli(...args) {
	const env = { ...process.env, ADWC_REVIEW_PORT: port };
	if (port === '38987') {
		env.ADWC_REVIEW_WORDPRESS_IMAGE = 'wordpress:php8.2-apache';
		env.ADWC_REVIEW_CLI_IMAGE = 'wordpress:cli-php8.2';
	}
	return execFileSync('docker', [...compose, '-p', project, 'run', '--rm', '--no-deps', 'cli', 'wp', ...args], {
		cwd: root, env, encoding: 'utf8', timeout: 60000,
	}).trim();
}
function state(user, input = [], site = '') {
	return JSON.parse(cli(`--url=${origin}${site}`, 'eval-file', '/adwc-tests/review-prompt-state.php', user, ...input.map(String)).split(/\r?\n/).at(-1));
}
async function login(browser, user, options = {}) {
	const context = await browser.newContext(options);
	const page = await context.newPage();
	await page.goto(`${origin}/wp-login.php?redirect_to=${encodeURIComponent(origin + '/')}`);
	await page.locator('#user_login').fill(user);
	await page.locator('#user_pass').fill(password);
	await Promise.all([page.waitForURL(`${origin}/`), page.locator('#wp-submit').click()]);
	return page;
}
async function visit(page, shown, site = '') {
	await page.goto(origin + site + dashboard);
	assert.equal(await page.locator(prompt).count(), Number(shown));
	if (shown) assert(await page.locator(prompt).isVisible());
}
async function dismiss(page, selector) {
	const response = page.waitForResponse(result => result.request().method() === 'POST' && result.url().endsWith(dashboard));
	await Promise.all([page.waitForURL(`**/index.php${widget}`), page.locator(selector).press('Enter')]);
	assert.equal((await response).status(), 303);
	assert.equal(await page.locator(prompt).count(), 0);
}
async function post(page, form, site = '') {
	return (await page.request.post(origin + site + dashboard, { form, maxRedirects: 0 })).status();
}
async function screenshot(page, name) {
	const card = page.locator(prompt);
	const overflows = await card.evaluate(element => element.scrollWidth > element.clientWidth);
	assert.equal(overflows, false);
	const box = page.locator(widget);
	await box.evaluate(element => window.scrollBy(0, element.getBoundingClientRect().top - 60));
	const { x, y, width } = await box.boundingBox();
	const filters = await box.locator('.adwc-filters').boundingBox();
	await page.screenshot({
		path: path.join(screenshots, name),
		clip: { x, y, width, height: filters.y - y + filters.height + 48 },
	});
}
async function captureScreenshots(browser) {
	for (const [locale, user, heading, close] of [
		['en', 'review_manager', 'Have you tried Advanced Dashboard for WooCommerce?', 'Dismiss review request'],
		['pl', 'review_polish', 'Czy korzystasz już z Advanced Dashboard for WooCommerce?', 'Zamknij prośbę o recenzję'],
	]) {
		for (const [layout, width] of [['desktop', 1440], ['mobile', 390]]) {
			const page = await login(browser, user, { viewport: { width, height: 1000 } });
			state(user, [age, 2]);
			await visit(page, true);
			assert(await page.getByRole('heading', { name: heading }).isVisible());
			assert(await page.getByRole('button', { name: close }).isVisible());
			await screenshot(page, `${layout}-${locale}.png`);
			await page.context().close();
		}
	}
	console.log('PASS: Real Polish language pack and English fallback. Responsive widget at 1440 px and 390 px.');
}

(async () => {
	fs.mkdirSync(screenshots, { recursive: true });
	const browser = await chromium.launch();
	try {
		if (mode === 'screenshots') {
			await captureScreenshots(browser);
			return;
		}
		const admin = await login(browser, 'adwc_admin', { viewport: { width: 1440, height: 1000 } });
		if (mode === 'persist') {
			assert.equal(state('adwc_admin'), 'shown');
			await visit(admin, false);
			console.log('PASS: The shown marker survived the package replacement and reactivation.');
			return;
		}
		if (mode === 'multisite') {
			assert.equal(state('adwc_admin'), 'shown');
			assert.equal(state('adwc_admin', [], '/shop'), '');
			await admin.goto(origin + '/wp-admin/network/index.php');
			assert.equal(await admin.locator(prompt).count(), 0);
			await visit(admin, false, '/shop');
			assert.equal(state('adwc_admin', [], '/shop').visits, 1);
			state('adwc_admin', [age, 2], '/shop');
			await visit(admin, true, '/shop');
			const subsiteNonce = await admin.locator(`${prompt} [name=${nonceName}]`).inputValue();
			assert.equal(await post(admin, { [nonceName]: subsiteNonce }), 403);
			await visit(admin, false, '/shop');
			await visit(admin, false);
			assert.equal(state('adwc_admin'), 'shown');
			assert.equal(state('adwc_admin', [], '/shop'), 'shown');
			console.log('PASS: Site-specific visits, display, nonce and state in multisite. No network notice.');
			return;
		}
		if (mode === 'upgrade') {
			assert.equal(cli('plugin', 'get', slug, '--field=version'), '1.0.0');
			await visit(admin, false);
			assert.equal(state('adwc_admin'), '');
			cli('plugin', 'install', `/adwc-fixtures/release-candidate/1.0.1/${slug}-local-rc-1.0.1.zip`, '--force', '--activate');
			assert.equal(cli('plugin', 'get', slug, '--field=version'), '1.0.1');
			assert.equal(state('adwc_admin'), '');
			console.log('PASS: Real 1.0.0 visit creates no state. Upgrade starts tracking in 1.0.1.');
		}

		const other = await login(browser, 'review_manager', { javaScriptEnabled: false });
		const contributor = await login(browser, 'review_contributor');
		await contributor.goto(origin + dashboard);
		assert.equal(await contributor.locator(widget).count(), 0);
		assert.equal(state('review_contributor'), '');
		await admin.goto(origin + '/wp-admin/plugins.php');
		assert.equal(await admin.locator('.adwc-review').count(), 0);
		assert.equal(state('adwc_admin'), '');
		await visit(admin, false);
		assert.equal(state('adwc_admin').visits, 1);
		state('adwc_admin', [age, 1]);
		await visit(admin, false);
		assert.equal(state('adwc_admin').visits, 2);
		await visit(other, false);
		assert.equal(state('review_manager').visits, 1);
		await visit(other, false);
		await visit(other, false);
		assert.equal(state('review_manager').visits, 3);
		console.log('PASS: First visit starts tracking. Time alone and visits alone are insufficient. Users are independent.');

		await visit(admin, true);
		assert.equal(await admin.locator('.adwc-review').count(), 1);
		assert.equal(state('adwc_admin'), 'shown');
		const nonce = await admin.locator(`${prompt} [name=${nonceName}]`).inputValue();
		const noNonce = await post(admin, { irrelevant: 'value' });
		assert.equal(noNonce, 200);
		assert.equal(await post(admin, { [nonceName]: 'wrong' }), 403);
		assert.equal(await post(admin, { [nonceName + '[]']: 'wrong' }), 403);
		assert.equal(await post(contributor, { [nonceName]: nonce }), 403);
		assert.equal(await post(other, { [nonceName]: nonce }), 403);
		assert.equal(state('adwc_admin'), 'shown');
		assert.equal(state('review_manager').visits, 3);
		console.log('PASS: Capabilities and nonce validation protect the dismissal form. A POST without the form cannot claim a prompt.');

		const parallel = await admin.context().newPage();
		await visit(parallel, false);
		await parallel.close();
		const leave = admin.getByRole('link', { name: 'Leave a review' });
		await leave.focus();
		await admin.keyboard.press('Tab');
		assert.equal(await admin.evaluate(() => document.activeElement.textContent), "Don't show again");
		await admin.keyboard.press('Tab');
		assert.equal(await admin.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Dismiss review request');
		await dismiss(admin, `${prompt} .adwc-review-close`);
		await visit(admin, false);
		console.log('PASS: One display across tabs. Keyboard reaches each control. The close button and the next visit stay dismissed.');

		state('review_manager', [age, 3]);
		await visit(other, true);
		await dismiss(other, `${prompt} .button-link`);
		await visit(other, false);
		console.log('PASS: “Don’t show again” works with JavaScript disabled.');

		state('review_manager', [age, 2]);
		await visit(other, true);
		const reviewLink = other.getByRole('link', { name: 'Leave a review' });
		assert.equal(await reviewLink.getAttribute('href'), reviewURL);
		await other.route(reviewURL.split('#')[0], route => {
			assert.equal(route.request().headers().referer, undefined);
			return route.fulfill({ body: 'WordPress.org review destination' });
		});
		await Promise.all([other.waitForURL(reviewURL), reviewLink.click()]);
		await other.goBack();
		assert.equal(await other.locator(prompt).isVisible(), false);
		await visit(other, false);
		assert.equal(state('review_manager'), 'shown');
		console.log('PASS: Review link works without JavaScript and shares no dashboard referrer. Back and reload keep the prompt hidden.');

		state('review_manager', [age, 2]);
		const secondTab = await other.context().newPage();
		await Promise.all([other.goto(origin + dashboard), secondTab.goto(origin + dashboard)]);
		assert.equal(await other.locator(prompt).count() + await secondTab.locator(prompt).count(), 1);
		console.log('PASS: Concurrent dashboard requests receive exactly one prompt.');

		if (mode === 'fresh') await captureScreenshots(browser);
	} finally {
		await browser.close();
	}
})().catch(error => { console.error(error); process.exitCode = 1; });
