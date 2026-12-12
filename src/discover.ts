// Android sends a broadcast. Older Samsung TV web apps can only resolve a
// hostname and make an HTTP request, so they use fleetboard.local:18787.
import { createSocket } from "node:dgram";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { BlockList } from "node:net";

export const discoveryPort = 8787;
export const locatorPort = 18787;
const mdns = "224.0.0.251";
const hostName = Buffer.from("\x0afleetboard\x05local\x00", "latin1");

export function interfaces(host: string) {
  return Object.values(networkInterfaces()).flatMap(entries => entries ?? []).filter(entry =>
    !entry.internal && entry.family === "IPv4" &&
    (host === "::" || host === "0.0.0.0" || entry.address === host));
}

export function reply(message: Buffer, port: number) {
  if (message.length !== 34) return null;
  const match = /^FLEETBOARD FIND 1 ([a-f0-9]{16})$/.exec(message.toString("latin1"));
  // The client takes the IP from the source of the reply, never a forwarded URL.
  return match ? `FLEETBOARD 1 ${match[1]} ${port}` : null;
}

// Only answer a direct A/ANY question for our own name. Ignore responses,
// compressed or unrelated names, and any other record types.
export function addressAnswer(message: Buffer, ip: string, legacy: boolean) {
  const end = 12 + hostName.length;
  if (message.length < end + 4 || message.readUInt16BE(2) & 0xf800 || !message.readUInt16BE(4) ||
      message.subarray(12, end).toString("latin1").toLowerCase() !== hostName.toString("latin1") ||
      ![1, 255].includes(message.readUInt16BE(end)) || (message.readUInt16BE(end + 2) & 0x7fff) !== 1) return null;
  const header = Buffer.from("000084000000000100000000", "hex");
  if (legacy) {
    header.writeUInt16BE(message.readUInt16BE(0));
    header.writeUInt16BE(1, 4);
  }
  return Buffer.concat([header, legacy ? message.subarray(12, end + 4) : Buffer.alloc(0),
    hostName, Buffer.from(legacy ? "000100010000000a0004" : "000180010000001e0004", "hex"),
    Buffer.from(ip.split(".").map(Number))]);
}

export function discover(host: string, port: number) {
  const networks = interfaces(host).map(({ address, cidr }) => {
    const mask = Number(cidr?.split("/")[1] ?? 32);
    const subnet = new BlockList();
    subnet.addSubnet(address, mask);
    return { address, subnet, mask };
  }).sort((a, b) => b.mask - a.mask);
  const local = (ip: string) => networks.find(n => n.subnet.check(ip));
  if (!networks.length) return () => {};

  const udp = createSocket("udp4");
  const dns = createSocket({ type: "udp4", reuseAddr: true });
  const locator = createServer((req, res) => {
    const ip = req.socket.localAddress;
    const loopback = ip === "127.0.0.1" && req.socket.remoteAddress === ip;
    const onLan = local(req.socket.remoteAddress ?? "") && networks.some(n => n.address === ip);
    if (req.method !== "GET" || req.url !== "/.well-known/fleetboard" || !(loopback || onLan)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*" }).end(JSON.stringify({ fleetboard: 1, address: ip, port }));
  });
  const warn = (name: string) => (err: NodeJS.ErrnoException) =>
    console.warn(`Fleetboard: ${name} discovery unavailable (${err.code}). Enter the hub address on the TV.`);
  udp.on("error", warn("UDP"));
  udp.on("message", (message, peer) => {
    if (peer.port === 0 || !local(peer.address)) return;
    const answer = reply(message, port);
    if (answer) udp.send(answer, peer.port, peer.address);
  });
  udp.bind(discoveryPort, "0.0.0.0");
  locator.on("error", warn("TV address"));
  if (port !== locatorPort) locator.listen(locatorPort, host === "::" ? "0.0.0.0" : host);

  dns.on("error", warn("mDNS"));
  dns.on("message", (message, peer) => {
    if (!peer.port) return;
    const network = local(peer.address);
    if (!network) return;
    const answer = addressAnswer(message, network.address, peer.port !== 5353);
    if (!answer) return;
    if (peer.port !== 5353 || message[12 + hostName.length + 2]! & 128) {
      dns.send(answer, peer.port, peer.address);
    } else {
      try { dns.setMulticastInterface(network.address); } catch { return; }
      dns.send(answer, 5353, mdns);
    }
  });
  dns.bind(5353, () => {
    dns.setMulticastTTL(255);
    for (const { address } of networks) {
      try { dns.addMembership(mdns, address); }
      catch (error) { warn("mDNS")(error as NodeJS.ErrnoException); }
    }
  });
  return () => {
    for (const socket of [udp, dns]) {
      try { socket.close(); } catch { /* failed to bind */ }
    }
    locator.close();
    locator.closeAllConnections();
  };
}
