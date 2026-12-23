// The people on the website, for the server. CommonJS on purpose: Cloudflare builds with an older Wrangler (3.114) that
// rejects `import … with { type: "json" }`, and Node rejects the import without it.
module.exports = require("../site/data/team.json");
