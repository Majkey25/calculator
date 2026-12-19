# Multi-purpose Calculator

[Open the calculator](https://majkey25.github.io/calculator/) or open [index.html](index.html) locally. The forms and calculation code live in that one file.

| Try this | Expected result |
| --- | --- |
| Enter `2 + 3 * 4` on the keyboard | `14` |
| Travel 90 km at 60 km/h | 1 hour 30 minutes |
| Convert 0 °C to Fahrenheit | 32 °F |
| Convert 1 kg to grams | 1,000 g |
| Convert hexadecimal `FF` to binary | `11111111` |

## Why the keypad gives 14

```mermaid
flowchart TD
    Input["2 + 3 × 4"] --> Sum["Read the first term, 2"]
    Sum --> Product["Read the next term, 3 × 4"]
    Product --> Add["Add 2 and 12"]
    Add --> Display["Display 14"]
```

In `evaluateExpression`, `readTerm` consumes multiplication and division before the outer loop adds or subtracts terms. The unit converters use separate input fields. For numeral conversion, a digit has to belong to the selected source base. For example, `102` is invalid in binary.

With Playwright and Chromium available, run `node --test tests/calculator.test.cjs`. The [tests](tests/calculator.test.cjs) cover keyboard input, touch controls and recovery from division by zero.

[Privacy and terms](legal.html)

## Contributing

Anyone can contribute. See [Contributing](CONTRIBUTING.md) for the fork-and-PR process and how to check your change.

## License

Original project code and documentation are available under the [MIT License](LICENSE). Third-party materials retain their own licenses.
