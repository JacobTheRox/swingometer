// All server suites run in ONE runtime, one after another. The suites share a database and a Durable Object namespace, and separate
// runtimes per file raced each other (and the runtime reloads Durable Objects between files), so they are imported here instead.
import "./accounts.suite";
import "./game.suite";
import "./room.suite";
import "./friendly.suite";
import "./timers.suite";
