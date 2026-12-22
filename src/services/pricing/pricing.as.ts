// Pricing service, written in AssemblyScript and compiled to WebAssembly.
// It reads and writes the binary frames described in src/broker/adapters/BinaryAdapter.ts.

const MAGIC: u32 = 0x42525043;
const HEADER: usize = 16;

const FAULT_OPCODE: u32 = 1;
const FAULT_ARITY: u32 = 2;
const FAULT_RANGE: u32 = 3;

const input = new StaticArray<u8>(256);
const output = new StaticArray<u8>(256);

export function inputPointer(): usize {
  return changetype<usize>(input);
}

export function outputPointer(): usize {
  return changetype<usize>(output);
}

function arg(index: i32): f64 {
  return load<f64>(inputPointer() + HEADER + <usize>index * 8);
}

function put(index: i32, value: f64): void {
  store<f64>(outputPointer() + HEADER + <usize>index * 8, value);
}

function cents(value: f64): f64 {
  return Math.round(value * 100) / 100;
}

/** Writes the response header and returns the length of the whole frame. */
function finish(status: u32, count: u32): i32 {
  const out = outputPointer();
  store<u32>(out, MAGIC);
  store<u32>(out + 4, status);
  store<u32>(out + 8, load<u32>(inputPointer() + 8));
  store<u32>(out + 12, count);
  return <i32>(HEADER + count * 8);
}

/** Opcode 1. unitPrice, quantity, taxPercent -> subtotal, discount, tax, total */
function quote(): i32 {
  const quantity = arg(1);
  if (arg(0) < 0 || quantity < 1 || arg(2) < 0) return finish(FAULT_RANGE, 0);
  const subtotal = cents(arg(0) * quantity);
  const discountRate: f64 = quantity >= 10 ? 0.1 : quantity >= 5 ? 0.05 : 0;
  const discount = cents(subtotal * discountRate);
  const tax = cents((subtotal - discount) * arg(2) / 100);
  put(0, subtotal);
  put(1, discount);
  put(2, tax);
  put(3, cents(subtotal - discount + tax));
  return finish(0, 4);
}

/** Opcode 2. total, months, monthlyRatePercent -> monthlyPayment, totalPaid, interest */
function installments(): i32 {
  const total = arg(0);
  const months = arg(1);
  const rate = arg(2) / 100;
  if (total < 0 || months < 1 || rate < 0) return finish(FAULT_RANGE, 0);
  const payment = cents(rate == 0 ? total / months : (total * rate) / (1 - Math.pow(1 + rate, -months)));
  put(0, payment);
  put(1, cents(payment * months));
  put(2, cents(payment * months - total));
  return finish(0, 3);
}

/** Handles the frame in the input buffer and returns the length of the answer. */
export function handle(): i32 {
  const opcode = load<u32>(inputPointer() + 4);
  if (opcode != 1 && opcode != 2) return finish(FAULT_OPCODE, 0);
  if (load<u32>(inputPointer() + 12) != 3) return finish(FAULT_ARITY, 0);
  return opcode == 1 ? quote() : installments();
}
