/* eslint-disable no-console */
import { type AnyBindingExpression, astVisit, Unparser } from '@aurelia/expression-parser';
import { AttributeBinding, ContentBinding, InterpolationPartBinding, LetBinding, ListenerBinding, PropertyBinding, RefBinding } from '@aurelia/runtime-html';
import { CallBinding } from './compat-call';
import { DelegateListenerBinding } from './compat-event';

let defined = false;
export const defineBindingMethods = () => {
  if (defined) return;
  defined = true;

  ([
    [PropertyBinding, 'Property binding'],
    [AttributeBinding, 'Attribute binding'],
    [ListenerBinding, 'Listener binding'],
    [CallBinding, 'Call binding'],
    [LetBinding, 'Let binding'],
    [InterpolationPartBinding, 'Interpolation binding'],
    [ContentBinding, 'Text binding'],
    [RefBinding, 'Ref binding'],
    [DelegateListenerBinding, 'Delegate Listener binding']
  ] as const).forEach(([b, name]) => {
    Object.defineProperty(
      b.prototype,
      'sourceExpression',
      {
        configurable: true,
        enumerable: false,
        get(this: InstanceType<typeof b>) {
          warn(name, this.ast);
          return this.ast;
        },
        set(this: InstanceType<typeof b>, v: unknown) {
          warn(name, this.ast);
          Reflect.set(this, 'ast', v);
        }
       }
    );
  });

  function warn(name: string, ast: AnyBindingExpression) {
    const visitor = new Unparser();
    astVisit(ast, visitor);
    console.warn(`[aurelia] ${name}: "sourceExpression" is deprecated. Use "ast" instead. Current expression: "${visitor.text}"`);
  }
};
