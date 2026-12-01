// Sets up Uptime Kuma: the account, the monitors and the public status page.
// Safe to run again. install.sh runs it in the container, with CONFIG
// ({ user, password, domain, logo }) declared on a line before it.
const io = require("socket.io-client")("http://localhost:3001", { transports: ["websocket"] });

const call = (event, ...args) =>
  new Promise((resolve, reject) => {
    setTimeout(() => reject(new Error(`${event}: no answer`)), 15000);
    io.emit(event, ...args, reply =>
      event === "needSetup" || reply.ok ? resolve(reply) : reject(new Error(`${event}: ${reply.msg}`))
    );
  });

const { user, password, domain, logo } = CONFIG;
const MONITORS = [
  { name: "Web app", url: `https://app.${domain}/` },
  { name: "API", url: `https://app.${domain}/.well-known/oauth-authorization-server`, keyword: "issuer" },
  { name: "Python execution", url: "http://sandworm-jupyter:8888/api", keyword: "version" },
  { name: "MCP", url: `https://mcp.${domain}/health` },
  { name: "Landing", url: `https://${domain}/` },
];

async function run() {
  const listed = new Promise(resolve => io.once("monitorList", resolve));
  if (await call("needSetup")) await call("setup", user, password);
  await call("login", { username: user, password, token: "" });
  const existing = Object.values(await listed);

  const monitorList = [];
  for (const monitor of MONITORS) {
    const found = existing.find(m => m.name === monitor.name);
    const id = found
      ? found.id
      : (
          await call("add", {
            ...monitor,
            type: monitor.keyword ? "keyword" : "http",
            method: "GET",
            interval: 60,
            retryInterval: 60,
            maxretries: 2,
            timeout: 48,
            maxredirects: 10,
            accepted_statuscodes: ["200-299"],
            expiryNotification: monitor.url.startsWith("https"),
            notificationIDList: {},
            kafkaProducerBrokers: [],
            kafkaProducerSaslOptions: { mechanism: "None" },
          })
        ).monitorID;
    monitorList.push({ id });
  }

  await call("addStatusPage", "Sandworm status", "status").catch(() => {}); // already there
  const { config } = await call("getStatusPage", "status");
  await call(
    "saveStatusPage",
    "status",
    {
      ...config,
      title: "Sandworm status",
      description: "Live status of Sandworm",
      theme: "auto",
      published: true,
      showPoweredBy: false,
      domainNameList: [`uptime.${domain}`],
    },
    logo,
    [{ name: "Sandworm", weight: 1, monitorList }]
  );
  console.log(`status page ready: ${monitorList.length} monitors`);
}

io.once("connect", () =>
  run().then(
    () => process.exit(0),
    error => {
      console.error(error.message);
      process.exit(1);
    }
  )
);
setTimeout(() => process.exit(1), 120000);
