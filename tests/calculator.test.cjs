// Run node --test tests/calculator.test.cjs with the playwright package and its Chromium build.
// For an external Playwright installation, set NODE_PATH to its node_modules directory.
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { after, before, test } = require('node:test');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

let browser;
before(async () => { browser = await chromium.launch({ channel: 'chromium' }); });
after(async () => { await browser?.close(); });

async function openCalculator(t, options) {
    const page = await browser.newPage(options);
    t.after(() => page.close());
    await page.goto(pathToFileURL(join(__dirname, '..', 'index.html')).href);
    return page;
}

for (const [keys, result] of [
    ['8--2', '10'],
    ['6/-*3', '18'],
    ['1,5x2', '3'],
    ['-2+3*-4', '-14'],
    ['0.1+0.2-0.3', '0'],
    ['1.005*100', '100.5'],
    ['0.1+0.2*-3', '-0.5'],
    ['0.1+0.2-0.30000000000000001', '-1e-17'],
    ['9007199254740991+2', '9007199254740993'],
    ['0.00000021=-0.0000002', '1e-8'],
    ['1000000000000000000000=*0.1', '100000000000000000000'],
    ['0.3/0.1', '3'],
    ['0.3/-0.4*0.3+0.225', '0'],
    ['9007199254740993/2=*2', '9007199254740993'],
    ['1/3*3', '1'],
]) {
    test(`keyboard evaluates ${keys}`, async t => {
        const page = await openCalculator(t);
        await page.keyboard.type(keys);
        await page.keyboard.press('Enter');
        assert.equal(await page.locator('#sciValue').textContent(), result);
    });
}

test('scientific results retain finite extremes and reject overflow', async t => {
    const page = await openCalculator(t);
    const cases = [
        ['5e-324+1-1', '5e-324'],
        ['0/5e-324', '0'],
        ['1e-323/2*1.0+1-1', '5e-324'],
        ['5.0e-323/1e1+1-1', '5e-324'],
        ['0.30000000000000001/0.1-3', '1e-16'],
        ['0.6/1.5', '0.4'],
        ['1e+308*1.1', '1.1e+308'],
        ['1e-999999999+1', '1'],
        ['0'.repeat(1000) + '12+3', '15'],
    ];
    for (const [expression, expected] of cases) {
        assert.equal(await page.evaluate(input => evaluateExpression(input), expression), expected, expression);
    }
    await assert.rejects(page.evaluate(() => evaluateExpression('1e+308*10')), /Invalid result/);
});

test('decimal results keep their digits when reused on the keypad', async t => {
    const page = await openCalculator(t, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    for (const name of ['Decimal point', '1', 'Add', 'Decimal point', '2', 'Equals', 'Subtract',
        'Decimal point', '3', 'Equals']) {
        await page.getByRole('button', { name, exact: true }).tap();
    }
    assert.equal(await page.locator('#sciExpression').textContent(), '0.3 − 0.3');
    assert.equal(await page.locator('#sciValue').textContent(), '0');
});

test('undoing a pending operation keeps a scientific notation result intact', async t => {
    const page = await openCalculator(t);
    await page.keyboard.type('1/10000000=+');
    await page.keyboard.press('Backspace');
    assert.equal(await page.locator('#sciValue').textContent(), '1e-7');
    await page.keyboard.type('5');
    assert.equal(await page.locator('#sciValue').textContent(), '5');
});

test('touch input recovers from division by zero and Enter evaluates once', async t => {
    const page = await openCalculator(t, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const tap = async (...keys) => {
        for (const name of keys) await page.getByRole('button', { name, exact: true }).tap();
    };
    const display = page.locator('#sciValue');
    await tap('9', 'Divide', '0', 'Equals');
    assert.equal(await display.textContent(), 'Error');
    await tap('Decimal point', '5', 'Multiply', '8');
    await page.keyboard.press('Enter');
    assert.equal(await display.textContent(), '4');
    assert.equal(await page.locator('#sciExpression').textContent(), '0.5 × 8');
    await tap('Subtract', 'Subtract', '2', 'Equals');
    assert.equal(await display.textContent(), '6');
});

test('returning to the calculator accepts shortcuts and keeps keyboard button activation', async t => {
    const page = await openCalculator(t);
    await page.keyboard.press('Tab');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Home');
    await page.keyboard.type('3+9');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#sciValue').textContent(), '12');

    await page.getByRole('button', { name: '7' }).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    assert.equal(await page.locator('#sciValue').textContent(), '77');
    await page.keyboard.type('-7');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#sciValue').textContent(), '70');
});

test('long expressions and results are reachable by keyboard on narrow screens', async t => {
    const page = await openCalculator(t, { viewport: { width: 320, height: 568 } });
    await page.keyboard.type('9007199254740991+0+0+0+0+0+0=');
    await page.locator('#scientificTab').focus();
    for (const id of ['sciExpression', 'sciDisplay']) {
        await page.keyboard.press('Tab');
        assert.equal(await page.locator(':focus').getAttribute('id'), id);
    }
    assert.equal(await page.locator('#sciValue').textContent(), '9007199254740991');
});

test('long binary results fit the panel on small screens', async t => {
    const page = await openCalculator(t, { viewport: { width: 320, height: 568 } });
    await page.getByRole('tab', { name: 'Numeral Systems' }).click();
    const source = page.getByLabel('Source Number');
    const result = page.locator('#conversionResult');
    await source.fill('9007199254740991');
    await page.getByLabel('Target Base').selectOption('2');
    await source.press('Enter');
    assert.equal(await result.textContent(), 'Converted Value: ' + '1'.repeat(53));
    assert.ok(await result.evaluate(el => el.scrollWidth <= el.clientWidth));
});

test('changing a conversion clears the previous result and steps', async t => {
    const page = await openCalculator(t);
    await page.getByRole('tab', { name: 'Numeral Systems' }).click();
    const source = page.getByLabel('Source Number');
    const result = page.locator('#conversionResult');
    await source.fill('32');
    await page.getByLabel('Target Base').selectOption('16');
    await source.press('Enter');
    assert.equal(await result.textContent(), 'Converted Value: 20');
    assert.ok(await page.locator('#calculationPath').textContent());
    await page.getByLabel('Source Base').selectOption('2');
    assert.equal(await result.textContent(), '');
    assert.equal(await page.locator('#calculationPath').textContent(), '');
    await source.press('Enter');
    assert.match(await result.textContent(), /valid binary/);
    await source.fill('11');
    assert.equal(await result.textContent(), '');
});
