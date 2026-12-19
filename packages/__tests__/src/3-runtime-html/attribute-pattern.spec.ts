import { DI } from '@aurelia/kernel';
import {
  attributePattern,
  AttributePatternDefinition,
  IAttributePattern,
  IAttributeParser,
  DotSeparatedAttributePattern,
  EventAttributePattern,
  ISyntaxInterpreter,
} from '@aurelia/template-compiler';
import { assert, createFixture } from '@aurelia/testing';

describe('3-runtime-html/attribute-pattern.spec.ts', function () {
  it('reconsiders a cached miss when the parser adds its pending patterns', function () {
    const container = DI.createContainer().register(EventAttributePattern);
    const name = 'click.trigger:left.stop.prevent';
    const interpreter = container.get(ISyntaxInterpreter);
    assert.strictEqual(interpreter.interpret(name).pattern, null);
    assert.strictEqual(container.get(IAttributeParser).parse(name, 'save()').command, 'trigger');
  });

  it('reconsiders a cached command when a more specific pattern is added', function () {
    const interpreter = DI.createContainer().get(ISyntaxInterpreter);
    interpreter.add([{ pattern: 'PART.PART', symbols: '.' }]);
    assert.strictEqual(interpreter.interpret('value.bind').pattern, 'PART.PART');
    interpreter.add([{ pattern: 'value.bind', symbols: '' }]);
    assert.strictEqual(interpreter.interpret('value.bind').pattern, 'value.bind');
  });

  it('uses registration data for a non-event command with an opaque tail', function () {
    @attributePattern({
      pattern: 'PART.pipe~PART',
      symbols: '.~',
      commandFallback: { command: 'one-time', symbols: '.~', tail: /^[^./]+(?:[./][^./]+)*$/g },
    })
    class PipePattern {
      constructor() { throw new Error('an unselected handler was instantiated'); }
      public 'PART.pipe~PART'(): never { throw new Error('an unselected handler was called'); }
    }

    const parser = DI.createContainer().register(DotSeparatedAttributePattern, PipePattern).get(IAttributeParser);
    const name = 'title.pipe~profile.full.name';
    const first = parser.parse(name, 'first');
    const second = parser.parse(name, 'second');
    assert.deepStrictEqual(first.parts, ['title', 'one-time', 'profile.full.name']);
    assert.deepStrictEqual([first.rawValue, second.rawValue], ['first', 'second']);
    assert.strictEqual(parser.parse('title.pipe~address.city.name', 'city').command, 'one-time');
    assert.strictEqual(parser.parse('title.pipe~a..b', 'value').command, null);

    const { getBy, component } = createFixture(
      '<button title.pipe~profile.name="value"></button>',
      { value: 'initial' },
      [PipePattern],
    );
    component.value = 'changed';
    assert.strictEqual(getBy('button').title, 'initial');
  });

  for (const [defs, tests] of [
    [
      [
        { pattern: 'PART.PART', symbols: '.' }
      ],
      [
        ['value.bind',  'PART.PART', ['value', 'bind']],
        ['.bind',       null,        []],
        ['bind',        null,        []],
        ['value.',      null,        []],
        ['value',       null,        []],
        ['.',           null,        []]
      ]
    ],
    [
      [
        { pattern: 'PART.PART', symbols: '.' },
        { pattern: 'asdf.PART', symbols: '.' },
        { pattern: 'PART.asdf', symbols: '.' }
      ],
      [
        ['value.bind', 'PART.PART',  ['value', 'bind']],
        ['.bind',       null,        []],
        ['bind',        null,        []],
        ['value.',      null,        []],
        ['value',       null,        []],
        ['.',           null,        []]
      ]
    ],
    [
      [
        { pattern: 'PART.PART', symbols: '.' },
        { pattern: ':PART', symbols: ':' }
      ],
      [
        ['value.bind',  'PART.PART',    ['value', 'bind']],
        [':.:',         'PART.PART',    [':', ':']],
        [':value.bind', 'PART.PART',    [':value', 'bind']],
        ['value.bind:', 'PART.PART',    ['value', 'bind:']],
        [':value',      ':PART',        ['value']],
        [':.',          ':PART',        ['.']],
        [':value.',     ':PART',        ['value.']],
        ['.bind',       null,           []],
        ['bind',        null,           []],
        ['value.',      null,           []],
        ['value',       null,           []],
        ['value:',      null,           []],
        ['.',           null,           []],
        [':',           null,           []],
        ['::',          null,           []],
        ['..',          null,           []],
        ['.:',          null,           []],
        ['.value:',     null,           []],
        ['value:bind',  null,           []]
      ]
    ],
    [
      [
        { pattern: 'PART.PART', symbols: '.' },
        { pattern: '@PART', symbols: '@' }
      ],
      [
        ['value.bind',  'PART.PART',    ['value', 'bind']],
        ['@.@',         'PART.PART',    ['@', '@']],
        ['@value.bind', 'PART.PART',    ['@value', 'bind']],
        ['value.bind@', 'PART.PART',    ['value', 'bind@']],
        ['@value',      '@PART',        ['value']],
        ['@.',          '@PART',        ['.']],
        ['@value.',     '@PART',        ['value.']],
        ['.bind',       null,           []],
        ['bind',        null,           []],
        ['value.',      null,           []],
        ['value',       null,           []],
        ['value@',      null,           []],
        ['.',           null,           []],
        ['@',           null,           []],
        ['@@',          null,           []],
        ['..',          null,           []],
        ['.@',          null,           []],
        ['.value@',     null,           []],
        ['value@bind',  null,           []]
      ]
    ],
    [
      [
        { pattern: 'PART.PART', symbols: '.' },
        { pattern: '@PART', symbols: '@' },
        { pattern: ':PART', symbols: ':' }
      ],
      [
        ['value.bind',   'PART.PART',    ['value', 'bind']],
        [':value',       ':PART',        ['value']],
        ['@value',       '@PART',        ['value']],
        [':.:',          'PART.PART',    [':', ':']],
        ['@.@',          'PART.PART',    ['@', '@']],
        [':value.bind',  'PART.PART',    [':value', 'bind']],
        ['@value.bind',  'PART.PART',    ['@value', 'bind']],
        ['@:value.bind', 'PART.PART',    ['@:value', 'bind']],
        [':@value.bind', 'PART.PART',    [':@value', 'bind']],
        ['@:value',      '@PART',        [':value']],
        [':@value',      ':PART',        ['@value']],
        ['value.bind:',  'PART.PART',    ['value', 'bind:']],
        ['value.bind@',  'PART.PART',    ['value', 'bind@']],
        [':value',       ':PART',        ['value']],
        ['@value',       '@PART',        ['value']],
        [':.',           ':PART',        ['.']],
        ['@.',           '@PART',        ['.']],
        [':value.',      ':PART',        ['value.']],
        ['@value.',      '@PART',        ['value.']],
        ['.bind',        null,           []],
        ['bind',         null,           []],
        ['value.',       null,           []],
        ['value',        null,           []],
        ['value:',       null,           []],
        ['value@',       null,           []],
        ['.',            null,           []],
        ['..',           null,           []],
        [':',            null,           []],
        ['@',            null,           []],
        ['::',           null,           []],
        ['@@',           null,           []],
        ['.:',           null,           []],
        ['.@',           null,           []],
        ['.value:',      null,           []],
        ['.value@',      null,           []],
        ['value:bind',   null,           []],
        ['value@bind',   null,           []]
      ]
    ],
    // overlapping characters for promise + i18n combo
    // then before t to make sure it still terminates at the correct position
    [
      [
        { pattern: "promise.resolve", symbols: '' },
        { pattern: "then", symbols: '' },
        { pattern: "catch", symbols: '' },
        { pattern: "ref", symbols: '' },
        { pattern: "PART.ref", symbols: '.' },
        { pattern: "PART.PART", symbols: '.' },
        { pattern: "PART.PART.PART", symbols: '.' },
        { pattern: 't.PART', symbols: '.' },
        { pattern: 'PART.t', symbols: '.' },
        { pattern: "t", symbols: '' },
        { pattern: "t.bind", symbols: '' },
        { pattern: "t-params.bind", symbols: '' },
      ],
      [
        ['t', 't', ['t']],
        ['tt.bind', 'PART.PART', ['tt', 'bind']],
        ['t.bind', 't.PART', ['t', 'bind']],
        ['then', 'then', ['then']],
        ['t-params.bind', 't-params.bind', ['t-params.bind']],
      ],
    ],
    [
      [
        { pattern: 'then', symbols: '' },
        { pattern: 'the', symbols: '' },
        { pattern: 'th', symbols: '' },
        { pattern: 't', symbols: '' },
        { pattern: 't.PART', symbols: '.' },
      ],
      [
        ['tt', null, []],
        ['t', 't', ['t']],
        ['th', 'th', ['th']],
        ['the', 'the', ['the']],
        ['then', 'then', ['then']],
      ],
    ],
    [
      [
        { pattern: 'then', symbols: '' },
        { pattern: 'the', symbols: '' },
        { pattern: 'th', symbols: '' },
        { pattern: 't', symbols: '' },
        { pattern: 't.PART', symbols: '.' },
      ],
      [
        ['then', 'then', ['then']],
        ['the', 'the', ['the']],
        ['th', 'th', ['th']],
        ['t', 't', ['t']],
        ['tt', null, []],
      ],
    ],
    [
      [
        { pattern: 't', symbols: '' },
        { pattern: 'th', symbols: '' },
        { pattern: 'the', symbols: '' },
        { pattern: 'then', symbols: '' },
        { pattern: 't.PART', symbols: '.' },
      ],
      [
        ['then', 'then', ['then']],
        ['the', 'the', ['the']],
        ['th', 'th', ['th']],
        ['t', 't', ['t']],
        ['tt', null, []],
      ],
    ],
    [
      [
        { pattern: 't', symbols: '' },
        { pattern: 'th', symbols: '' },
        { pattern: 'the', symbols: '' },
        { pattern: 'then', symbols: '' },
        { pattern: 't.PART', symbols: '.' },
      ],
      [
        ['t', 't', ['t']],
        ['th', 'th', ['th']],
        ['the', 'the', ['the']],
        ['then', 'then', ['then']],
        ['tt', null, []],
      ],
    ],
  ] as [AttributePatternDefinition[], [string, string, string[]][]][]) {
    describe(`[UNIT] parse [${defs.map(d => d.pattern)}]`, function () {
      for (const [value, match, parts] of tests) {
        it(`parse [${defs.map(d => d.pattern)}] -> interpret [${value}] -> match=[${match}]`, function () {
          let receivedRawName: string;
          let receivedRawValue: string;
          let receivedParts: string[];

          // disabling ts error since we are ensuring that the class has all the pattern methods
          // eslint-disable-next-line @typescript-eslint/ban-ts-comment
          // @ts-expect-error
          @attributePattern(...defs)
          class ThePattern {}
          for (const { pattern } of defs) {
            ThePattern.prototype[pattern] = (rawName, rawValue, parts) => {
              receivedRawName = rawName;
              receivedRawValue = rawValue;
              receivedParts = parts;
            };
          }
          const container = DI.createContainer();
          container.register(ThePattern as any);
          const interpreter = container.get(ISyntaxInterpreter);
          const attrPattern = container.get(IAttributePattern);
          interpreter.add(defs);

          const result = interpreter.interpret(value);
          if (match != null) {
            assert.strictEqual(result.pattern, match);
            assert.strictEqual(
              defs.map(d => d.pattern).includes(result.pattern),
              true,
              `patternDefs.map(d => d.pattern).indexOf(result.pattern) >= 0\n  result: ${result.pattern}`
            );
            attrPattern[result.pattern](value, 'foo', result.parts);
            assert.strictEqual(receivedRawName, value, `receivedRawName`);
            assert.strictEqual(receivedRawValue, 'foo', `receivedRawValue`);
            assert.deepStrictEqual(receivedParts, result.parts, `receivedParts`);
          } else {
            assert.strictEqual(
              !defs.map(d => d.pattern).includes(result.pattern),
              true,
              `patternDefs.map(d => d.pattern).indexOf(result.pattern) === -1`
            );
          }

          assert.deepStrictEqual(result.parts, parts, `result.parts`);
        });
      }
    });
  }
});
