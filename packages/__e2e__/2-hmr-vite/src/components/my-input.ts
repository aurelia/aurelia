import { bindable } from '@aurelia/runtime-html';

export class MyInput {
  @bindable value = '';

  public constructor() {
    sessionStorage.setItem('inputCreations', String(Number(sessionStorage.getItem('inputCreations')) + 1));
  }
}
