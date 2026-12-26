/**
 * A zip whose entries all point at one deflate stream that inflates to
 * nothing: no limit on the output catches it, and each entry costs the time.
 */
export const overlappedZip = (count: number, streamBytes: number): Buffer => {
  const emptyBlock = Buffer.from([0, 0, 0, 0xff, 0xff]);
  const data = Buffer.concat([
    Buffer.alloc(streamBytes - (streamBytes % emptyBlock.length), emptyBlock),
    Buffer.from([1, 0, 0, 0xff, 0xff]),
  ]);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04_03_4b_50, 0);
  local.writeUInt16LE(8, 8);
  const directory = Array.from({ length: count }, (_, index) => {
    const name = Buffer.from(`part${index}.xml`);
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02_01_4b_50, 0);
    header.writeUInt16LE(8, 10);
    header.writeUInt32LE(data.length, 20);
    header.writeUInt16LE(name.length, 28);
    return Buffer.concat([header, name]);
  });
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06_05_4b_50, 0);
  end.writeUInt32LE(local.length + data.length, 16);
  return Buffer.concat([local, data, ...directory, end]);
};
