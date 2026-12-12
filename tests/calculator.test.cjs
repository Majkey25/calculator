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

test('travel time rounds at the millisecond boundary after both unit conversions', async t => {
    const page = await openCalculator(t);
    await page.getByRole('tab', { name: 'Distance to Time' }).click();
    for (const [distance, unit, speed, speedUnit, expected] of [
        ['0.5005', 'm', '1', 'mps', '0h 0m 0s 501ms'],
        ['0.00050049999999999999', 'km', '3.6', 'kmph', '0h 0m 0s 500ms'],
        ['0.0599995', 'km', '1', 'mps', '0h 1m 0s 0ms'],
        ['3599.9995', 'm', '3.6', 'kmph', '1h 0m 0s 0ms'],
        ['1e308', 'km', '1e308', 'kmph', '1h 0m 0s 0ms'],
        ['0', 'm', '1', 'mps', '0h 0m 0s 0ms'],
    ]) {
        await page.locator('#distance').fill(distance);
        await page.locator('#distanceUnit').selectOption(unit);
        await page.locator('#speed').fill(speed);
        await page.locator('#speedUnit').selectOption(speedUnit);
        await page.locator('#speed').press('Enter');
        assert.equal(await page.locator('#result').textContent(), 'Time: ' + expected, distance);
    }
    await page.locator('#speed').fill('0');
    await page.locator('#speed').press('Enter');
    assert.equal(await page.locator('#result').textContent(), 'Enter valid distance and speed.');
});

test('weight conversions round the original input once when switching units', async t => {
    const page = await openCalculator(t);
    await page.getByRole('tab', { name: 'Weight' }).click();
    const weight = page.locator('#weight');
    const target = page.locator('#weightTo');
    const result = page.locator('#weightResult');
    await page.getByLabel('Source weight unit').selectOption('g');
    await weight.pressSequentially('1015');
    for (const [unit, expected] of [['kg', '1.02 Kg'], ['lb', '2.24 Lb'], ['g', '1015.00 G'], ['kg', '1.02 Kg']]) {
        await target.selectOption(unit);
        assert.equal(await result.textContent(), '');
        await weight.press('Enter');
        assert.equal(await result.textContent(), 'Converted Weight: ' + expected);
        assert.equal(await weight.inputValue(), '1015');
    }
});

test('weight rounding distinguishes decimal ties from nearby values', async t => {
    const page = await openCalculator(t);
    await page.getByRole('tab', { name: 'Weight' }).click();
    const weight = page.locator('#weight');
    for (const [value, from, to, expected] of [
        ['1014.99999999999999', 'g', 'kg', '1.01 Kg'],
        ['1015.00000000000001', 'g', 'kg', '1.02 Kg'],
        ['2.5e2', 'kg', 'lb', '551.16 Lb'],
        ['0.0022376893', 'lb', 'g', '1.02 G'],
        ['9007199254740993.125', 'kg', 'kg', '9007199254740993.13 Kg'],
    ]) {
        await page.locator('#weightFrom').selectOption(from);
        await page.locator('#weightTo').selectOption(to);
        await weight.fill(value);
        await weight.press('Enter');
        assert.equal(await page.locator('#weightResult').textContent(), 'Converted Weight: ' + expected, value);
    }
});

test('temperature ties round away from zero after applying offsets on mobile', async t => {
    const page = await openCalculator(t, {
        viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'cs-CZ',
    });
    await page.getByRole('tab', { name: 'Temperature' }).tap();
    for (const [value, from, to, expected] of [
        ['272.145', 'kelvin', 'celsius', '-1.01 Celsius'],
        ['-273.155', 'celsius', 'kelvin', '-0.01 Kelvin'],
        ['32.009', 'fahrenheit', 'kelvin', '273.16 Kelvin'],
        ['33.826999999999999', 'fahrenheit', 'celsius', '1.01 Celsius'],
        ['33.827', 'fahrenheit', 'celsius', '1.02 Celsius'],
        ['-.004', 'celsius', 'celsius', '-0.00 Celsius'],
    ]) {
        await page.locator('#tempFrom').selectOption(from);
        await page.locator('#tempTo').selectOption(to);
        await page.locator('#temperature').fill(value);
        await page.getByRole('button', { name: 'Convert Temperature' }).tap();
        assert.equal(await page.locator('#tempResult').textContent(), 'Converted Temperature: ' + expected, value);
    }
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
