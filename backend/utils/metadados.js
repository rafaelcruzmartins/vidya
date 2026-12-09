import fs from "fs";
import path from "path";

// Pastas de marcação, lidas dentro da biblioteca de cursos:
//
//   <curso>/_curso/          marca a pasta como curso (pode ficar vazia)
//     curso.yaml             nome, autor e descricao (todos opcionais)
//     <uma imagem>           capa do curso
//
//   <qualquer pasta>/_autor/
//     autor.yaml             nome e descricao do autor
//
// O autor da _autor vale para todos os cursos abaixo dela, em qualquer nível;
// vale a _autor mais próxima do curso. O "autor" preenchido no curso.yaml
// vence; vazio ou ausente, vale o herdado.

export const PASTA_CURSO = "_curso";
export const PASTA_AUTOR = "_autor";
export const ARQUIVO_CURSO = "curso.yaml";
export const ARQUIVO_AUTOR = "autor.yaml";

const IMAGEM_EXT = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".avif",
  ".gif",
  ".bmp",
  ".tif",
  ".tiff",
]);

// Pasta que começa com "_" ou "." não é módulo nem agrupador: é marcação
// (_curso, _autor) ou coisa do sistema.
export const pastaIgnorada = (nome) =>
  nome.startsWith("_") || nome.startsWith(".");

// Arquivos que o Windows e o macOS criam sozinhos nas pastas e que não são
// material de ninguém.
const LIXO_DO_SISTEMA = new Set(["thumbs.db", "desktop.ini", ".ds_store"]);
export const arquivoIgnorado = (nome) =>
  nome.startsWith(".") || LIXO_DO_SISTEMA.has(nome.toLowerCase());

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

const tirarAspas = (valor) => {
  const v = valor.trim();
  if (
    v.length >= 2 &&
    ((v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'")))
  ) {
    return v.slice(1, -1);
  }
  return v;
};

// Subconjunto de YAML suficiente para estes arquivos: "chave: valor" por linha,
// comentários com #, valores com ou sem aspas e texto de várias linhas com
// "chave: |" (mantém as quebras) ou "chave: >" (junta numa linha só), com as
// linhas seguintes indentadas. Evita trazer uma biblioteca só para isso.
export const lerYamlSimples = (texto) => {
  const resultado = {};
  const linhas = texto.replace(/^﻿/, "").replace(/\r\n?/g, "\n").split("\n");

  for (let i = 0; i < linhas.length; i++) {
    const linha = linhas[i];
    if (!linha.trim() || linha.trim().startsWith("#")) continue;
    if (/^\s/.test(linha)) continue;

    const m = linha.match(/^([^:#]+?)\s*:\s?(.*)$/);
    if (!m) continue;
    const chave = m[1].trim().toLowerCase();
    let valor = m[2];

    const bloco = valor.trim().match(/^([|>])[+-]?$/);
    if (bloco) {
      const partes = [];
      while (
        i + 1 < linhas.length &&
        (linhas[i + 1].trim() === "" || /^\s/.test(linhas[i + 1]))
      ) {
        i++;
        partes.push(linhas[i]);
      }
      while (partes.length && !partes[partes.length - 1].trim()) partes.pop();
      const recuo = Math.min(
        ...partes.filter((p) => p.trim()).map((p) => p.match(/^\s*/)[0].length),
      );
      const limpas = partes.map((p) => (p.trim() ? p.slice(recuo) : ""));
      resultado[chave] =
        bloco[1] === "|"
          ? limpas.join("\n")
          : limpas.join(" ").replace(/\s+/g, " ").trim();
      continue;
    }

    // Comentário no fim da linha só vale fora de aspas.
    if (!/^\s*["']/.test(valor)) valor = valor.replace(/\s+#.*$/, "");
    resultado[chave] = tirarAspas(valor);
  }

  return resultado;
};

const lerArquivoYaml = (arquivo) => {
  try {
    return lerYamlSimples(fs.readFileSync(arquivo, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error(`Não foi possível ler ${arquivo}:`, error.message);
    }
    return {};
  }
};

const texto = (valor) =>
  typeof valor === "string" && valor.trim() ? valor.trim() : null;

const ehPasta = (caminho) => {
  try {
    return fs.statSync(caminho).isDirectory();
  } catch {
    return false;
  }
};

// Dados de um curso a partir da sua pasta _curso.
export const lerCurso = (dirCurso) => {
  const pasta = path.join(dirCurso, PASTA_CURSO);
  const yaml = lerArquivoYaml(path.join(pasta, ARQUIVO_CURSO));

  let capa = null;
  try {
    const imagens = fs
      .readdirSync(pasta)
      .filter((f) => IMAGEM_EXT.has(path.extname(f).toLowerCase()))
      .filter((f) => !arquivoIgnorado(f))
      .sort(collator.compare);
    if (imagens.length > 1) {
      console.warn(
        `${pasta}: ${imagens.length} imagens; usando ${imagens[0]} como capa`,
      );
    }
    if (imagens.length) capa = path.join(pasta, imagens[0]);
  } catch {
    capa = null;
  }

  return {
    nome: texto(yaml.nome),
    autor: texto(yaml.autor),
    descricao: texto(yaml.descricao),
    capa,
  };
};

const lerAutor = (dir) => {
  const pasta = path.join(dir, PASTA_AUTOR);
  if (!ehPasta(pasta)) return null;
  const yaml = lerArquivoYaml(path.join(pasta, ARQUIVO_AUTOR));
  const nome = texto(yaml.nome);
  if (!nome) return null;
  return { nome, descricao: texto(yaml.descricao) };
};

// Percorre a biblioteca atrás das pastas com _curso. Não entra em pastas de
// marcação nem dentro de um curso já encontrado (não há curso dentro de curso).
// O autor herdado desce pela árvore e é trocado por cada _autor no caminho.
export const descobrirCursos = (raiz) => {
  const cursos = [];

  const visitar = (dir, autorHerdado, profundidade) => {
    if (profundidade > 20) return;
    const autorAqui = lerAutor(dir) || autorHerdado;

    if (dir !== raiz && ehPasta(path.join(dir, PASTA_CURSO))) {
      cursos.push({ dir, autorHerdado: autorAqui });
      return;
    }

    let nomes;
    try {
      nomes = fs.readdirSync(dir);
    } catch (error) {
      console.error(`Não foi possível ler ${dir}:`, error.message);
      return;
    }

    for (const nome of nomes.sort(collator.compare)) {
      if (pastaIgnorada(nome)) continue;
      const filho = path.join(dir, nome);
      if (ehPasta(filho)) visitar(filho, autorAqui, profundidade + 1);
    }
  };

  visitar(raiz, null, 0);
  return cursos;
};

// Autor final do curso: o do curso.yaml vence; sem ele, o da _autor.
export const autorDoCurso = (meta, autorHerdado) => {
  if (meta.autor) {
    const herdadoIgual =
      autorHerdado && autorHerdado.nome.toLowerCase() === meta.autor.toLowerCase();
    return {
      nome: meta.autor,
      descricao: herdadoIgual ? autorHerdado.descricao : null,
    };
  }
  return autorHerdado || null;
};
