import { type IValidationController, type ValidationEvent, ValidationResultTarget } from '../validation-controller';

// The subscriber can leave before the field resets, missing the removal of its errors.
// Check which results the controller still holds on rebind.
/** @internal */
export function removeStaleErrors(errors: ValidationResultTarget[] | undefined, controller: IValidationController): void {
  if (errors == null) return;
  for (let i = errors.length - 1; i >= 0; --i) {
    if (!controller.results.includes(errors[i].result)) {
      errors.splice(i, 1);
    }
  }
}

export function updateErrors(errors: ValidationResultTarget[], host: HTMLElement, event: ValidationEvent): void {
  for (const { result } of event.removedResults) {
    if (errors.length === 0) break;
    const index = errors.findIndex(x => x.result === result);
    if (index !== -1) {
      errors.splice(index, 1);
    }
  }

  for (const { result, targets } of event.addedResults) {
    if (result.valid) continue;
    const local = targets.filter(target => host.contains(target));
    if (local.length > 0) {
      errors.push(new ValidationResultTarget(result, local));
    }
  }

  if (errors.length > 1) {
    errors.sort(compareTargets);
  }
}

function compareTargets(a: ValidationResultTarget, b: ValidationResultTarget): number {
  const left = a.targets[0];
  const right = b.targets[0];
  if (left === right) return 0;
  return (left.compareDocumentPosition(right) & 2 /* DOCUMENT_POSITION_PRECEDING */) === 0 ? -1 : 1;
}
