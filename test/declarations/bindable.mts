import { Bindable, CustomElement } from 'aurelia';

const Row = CustomElement.define({ name: 'account-row', bindables: ['accountCode'] }, class { accountCode = ''; });
const definition = CustomElement.getDefinition(Row);
export const attribute = definition.bindables.accountCode.attribute;
const valid: string = attribute;
const names: string[] = Bindable.getAll(Row).map(b => b.name);

// @ts-expect-error the resolved attribute name is text, not a number
const invalid: number = attribute;
// @ts-expect-error getAll takes a constructor, not a rendered instance
Bindable.getAll(new Row());
// @ts-expect-error the metadata writer is internal, not part of Bindable
Bindable._add;
