// The database keeps quantities as integers, in thousandths of a unit, so that
// they add up exactly.

export function toThousandths(quantity: number) {
  return Math.round(quantity * 1000);
}

export function fromThousandths(thousandths: number) {
  return thousandths / 1000;
}
