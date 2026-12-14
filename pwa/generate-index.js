import fs from 'fs';
import path from 'path';
import matter from 'gray-matter';
import { fileURLToPath } from 'url';
import { parseCook, cookToText, readEntryFields } from './cook-parser.js';
import { buildTable } from './cook-table.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const RECEPTEN_DIR = path.resolve(__dirname, '../Recepten');
const PUBLIC_DIR = path.resolve(__dirname, 'public');
const RECIPES_PUBLIC_DIR = path.join(PUBLIC_DIR, 'recipes');
const INDEX_FILE = path.join(PUBLIC_DIR, 'recipes_index.json');
const BUILD_INFO_FILE = path.join(PUBLIC_DIR, 'build_info.json');

// Ensure public/recipes directory exists (fully regenerated each run, so
// removed/renamed source recipes never linger as stale copies)
if (fs.existsSync(RECIPES_PUBLIC_DIR)) {
  fs.rmSync(RECIPES_PUBLIC_DIR, { recursive: true, force: true });
}
fs.mkdirSync(RECIPES_PUBLIC_DIR, { recursive: true });

// Function to recursively find all recipe files (.cook is the main format,
// .md is legacy and still supported during/after the migration)
function findRecipeFiles(dir, fileList = []) {
  const files = fs.readdirSync(dir);

  for (const file of files) {
    const filePath = path.join(dir, file);
    if (fs.statSync(filePath).isDirectory()) {
      findRecipeFiles(filePath, fileList);
    } else if (filePath.endsWith('.cook') || filePath.endsWith('.md')) {
      fileList.push(filePath);
    }
  }

  return fileList;
}

// Obsidian leaves inline YAML arrays with bare `#tag` values, which breaks
// standard YAML parsers (the # starts a comment). Example:
// tags: [#recept/taart, #recept/kokos] -> tags: ["#recept/taart", "#recept/kokos"]
function quoteInlineTags(fileContent) {
  return fileContent.replace(/tags:\s*\[(.*?)\]/g, (match, tagsInner) => {
    const quotedTags = tagsInner.split(',').map(t => {
      const trimmed = t.trim();
      if (trimmed.startsWith('"') || trimmed.startsWith("'")) return trimmed;
      return `"${trimmed}"`;
    }).join(', ');
    return `tags: [${quotedTags}]`;
  });
}

function generateIndex() {
  console.log(`Scanning for recipes in ${RECEPTEN_DIR}...`);
  const recipeFiles = findRecipeFiles(RECEPTEN_DIR);

  const recipesIndex = [];
  let cookCount = 0;
  let mdCount = 0;
  let tableCount = 0;

  for (const filePath of recipeFiles) {
    const fileName = path.basename(filePath);

    // Skip template files and internal notes
    if (fileName.toLowerCase().startsWith('template') || fileName.startsWith('_')) {
      continue;
    }

    try {
      const isCook = filePath.endsWith('.cook');
      const fileContent = quoteInlineTags(fs.readFileSync(filePath, 'utf-8'));
      const parsed = matter(fileContent);

      const relativePath = path.relative(RECEPTEN_DIR, filePath);
      const destPath = path.join(RECIPES_PUBLIC_DIR, relativePath);

      // Ensure destination directory exists
      const destDir = path.dirname(destPath);
      if (!fs.existsSync(destDir)) {
        fs.mkdirSync(destDir, { recursive: true });
      }

      // Copy the file
      fs.copyFileSync(filePath, destPath);

      // Create index entry
      const cleanRelativePath = relativePath.replace(/\\/g, '/');
      const slug = cleanRelativePath.replace(/\.(cook|md)$/, '');
      const urlPath = `/recipes/${cleanRelativePath}`;

      const fields = readEntryFields(parsed.data);
      if (!fields.title) fields.title = fileName.replace(/\.(cook|md)$/, '');

      const entry = {
        id: slug,
        slug: slug,
        ...fields,
        url: urlPath,
      };

      if (isCook) {
        const cook = parseCook(parsed.content);
        entry.format = 'cook';
        entry.cook = cook;
        entry.ingredients = cook.ingredients.map(i => i.name);
        entry.content = cookToText(cook); // Including content for full-text search

        // Tabular view ( zie cook-table.js ): rooster voor de PWA-tabel.
        const built = buildTable(cook);
        if (built.ok) {
          entry.table = built.grid;
          tableCount += 1;
        } else {
          entry.table = null;
          console.warn(`  no table for "${fields.title}": ${built.error}`);
        }
        for (const note of built.notes || []) {
          console.warn(`  note "${fields.title}": ${note}`);
        }
        cookCount += 1;
      } else {
        entry.format = 'markdown';
        entry.content = parsed.content; // Including content for full-text search
        mdCount += 1;
      }

      recipesIndex.push(entry);

    } catch (err) {
      console.error(`Error processing file ${filePath}:`, err);
    }
  }

  // Write the index to public/recipes_index.json
  fs.writeFileSync(INDEX_FILE, JSON.stringify(recipesIndex, null, 2));

  // Write build info to public/build_info.json
  const buildInfo = {
    buildTime: new Date().toISOString(),
    recipeCount: recipesIndex.length,
    cookCount,
    markdownCount: mdCount,
    tableCount,
  };
  fs.writeFileSync(BUILD_INFO_FILE, JSON.stringify(buildInfo, null, 2));

  console.log(`Successfully generated index with ${recipesIndex.length} recipes (${cookCount} .cook, ${mdCount} .md, ${tableCount} with tabular view).`);
}

generateIndex();
