import express from "express";
import sequelize, {
  applySqlitePragmas,
  ensureSchemaColumns,
} from "./config/database.js";
import crypto from "crypto";
import cors from "cors";
import passport from "passport";
import { Strategy as LocalStrategy } from "passport-local";
import session from "express-session";
import sessionConnect from "connect-session-sequelize";
import { User, Server } from "./models/index.js";
import authRoutes, { SENHA_VAZIA } from "./routes/auth.js";
import adminRoutes from "./routes/admin.js";
import driveRoutes from "./routes/drive.js";
import homeRoutes from "./routes/home.js";
import courseRoutes from "./routes/course.js";
import categoryRoutes from "./routes/category.js";
import instructorRoutes from "./routes/instructor.js";
import dashboardRoutes from "./routes/dashboard.js";
import userRoutes from "./routes/user.js";
import searchRoutes from "./routes/search.js";
import { populateUser } from "./middleware/owner.js";
import { promises as fsp } from "fs";
import path from "path";
import { ASSETS_PATH, WEB_PATH, PORT, KEYS_PATH } from "./config/path.js";
const SequelizeStore = sessionConnect(session.Store);
const app = express();

const secretKey = async () => {
  const filepath = KEYS_PATH;
  try {
    const fileContent = await fsp.readFile(filepath, "utf8");
    const data = JSON.parse(fileContent);
    return data.expressSecret;
  } catch (error) {
    console.log("No key found generating new key");
  }
  const data = {};
  const newKey = crypto.randomBytes(16).toString("hex");
  data.expressSecret = newKey;
  await fsp.writeFile(filepath, JSON.stringify(data, null, 2));
  return newKey;
};
const expressSecret = await secretKey();
const syncdb = async () => {
  await applySqlitePragmas();
  await sequelize.sync({ logging: false });
  await ensureSchemaColumns();
  console.log("Database & tables created!");
  await Server.findOrCreate({
    where: { name: "VIDYA" },
    defaults: { name: "VIDYA" },
  });
};
// Precisa terminar antes de o servidor aceitar requisições: a primeira coisa
// que o navegador pede é /isFirstStartUp, que lê a tabela criada aqui.
await syncdb();

passport.use(
  new LocalStrategy(async (username, password, done) => {
    if (password === SENHA_VAZIA) password = "";
    try {
      const user = await User.findOne({ where: { username } });
      if (!user) {
        const dummySalt = crypto.randomBytes(16).toString("hex");
        crypto.pbkdf2Sync(expressSecret, dummySalt, 1000, 64, "sha512");
        return done(null, false, { message: "Invalid credentials" });
      }
      let isPasswordValid;
      try {
        const inputHash = crypto
          .pbkdf2Sync(password, user.salt, 1000, 64, "sha512")
          .toString("hex");
        isPasswordValid = crypto.timingSafeEqual(
          Buffer.from(inputHash),
          Buffer.from(user.password),
        );
      } catch (err) {
        return done(err);
      }
      if (!isPasswordValid) {
        return done(null, false, { message: "Invalid credentials" });
      }
      return done(null, user);
    } catch (error) {
      return done(error);
    }
  }),
);

passport.serializeUser((user, done) => done(null, user.id));
passport.deserializeUser(async (id, done) => {
  try {
    const user = await User.findByPk(id);
    done(null, user);
  } catch (error) {
    console.error(error);
    const serverError = new Error("Internal server error");
    serverError.status = 500;
    done(serverError);
  }
});

app.use(
  cors({
    origin: function (origin, callback) {
      callback(null, origin);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
  }),
);

app.use(express.json());
app.use(
  "/assets",
  express.static(ASSETS_PATH, {
    maxAge: "1y",
  }),
);
app.use(express.static(WEB_PATH));

// O modelo Session só existe depois desta linha. Como o sequelize.sync() já
// rodou, a tabela dele precisa ser criada à parte, com o sessionStore.sync()
// logo abaixo — sem isso nenhuma requisição autenticada funciona.
const sessionStore = new SequelizeStore({ db: sequelize });
await sessionStore.sync();

app.use(
  session({
    secret: expressSecret,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: false,
      sameSite: "strict",
      maxAge: 24 * 60 * 60 * 1000,
    },
  }),
);

app.use(passport.initialize());
app.use(passport.session());
app.use(populateUser);
app.use("/api/auth", authRoutes);
app.use("/api/user", userRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/drive", driveRoutes);
app.use("/api/home", homeRoutes);
app.use("/api/course", courseRoutes);
app.use("/api/category", categoryRoutes);
app.use("/api/instructor", instructorRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/search", searchRoutes);

app.get("/isFirstStartUp", async (req, res) => {
  try {
    const [server] = await Server.findOrCreate({
      where: { name: "VIDYA" },
      defaults: { name: "VIDYA" },
    });
    res.status(200).json(server.isFirstStartUp);
  } catch (error) {
    console.error("Error reading server state:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});
app.get("*", (req, res) => {
  res.sendFile(path.join(WEB_PATH, "index.html"));
});
app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
