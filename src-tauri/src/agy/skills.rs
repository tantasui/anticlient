//! Discovers agent skills that `agy` expands as `/skill-name` slash commands.
//!
//! Skills live in `<root>/skills/<dir>/SKILL.md` with a YAML front matter block
//! holding `name` and `description`. Roots are scanned workspace first, then
//! global, then built-in; the first skill seen for a given name wins.

use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
pub struct SkillEntry {
    pub name: String,
    pub description: String,
    /// "workspace", "global" or "builtin".
    pub source: &'static str,
}

pub async fn list_skills(workspace: Option<String>) -> Vec<SkillEntry> {
    let mut roots: Vec<(PathBuf, &'static str)> = Vec::new();

    if let Some(ws) = workspace.filter(|w| !w.trim().is_empty()) {
        roots.push((Path::new(&ws).join(".agents").join("skills"), "workspace"));
    }
    if let Ok(home) = std::env::var("HOME") {
        let gemini = Path::new(&home).join(".gemini");
        roots.push((gemini.join("antigravity").join("skills"), "global"));
        roots.push((gemini.join("antigravity-cli").join("skills"), "global"));
        roots.push((
            gemini
                .join("antigravity-cli")
                .join("builtin")
                .join("skills"),
            "builtin",
        ));
        roots.push((
            gemini.join("antigravity").join("builtin").join("skills"),
            "builtin",
        ));
    }

    let mut seen = HashSet::new();
    let mut out = Vec::new();

    for (root, source) in roots {
        let Ok(mut entries) = tokio::fs::read_dir(&root).await else {
            continue;
        };
        let mut found = Vec::new();
        while let Ok(Some(entry)) = entries.next_entry().await {
            let skill_md = entry.path().join("SKILL.md");
            let Ok(raw) = tokio::fs::read_to_string(&skill_md).await else {
                continue;
            };
            let dir_name = entry.file_name().to_string_lossy().into_owned();
            let (name, description) = parse_front_matter(&raw);
            let name = name.unwrap_or(dir_name);
            if seen.insert(name.clone()) {
                found.push(SkillEntry {
                    name,
                    description: description.unwrap_or_default(),
                    source,
                });
            }
        }
        found.sort_by(|a, b| a.name.cmp(&b.name));
        out.extend(found);
    }

    out
}

/// Minimal front matter reader for the `name` and `description` keys,
/// including folded (`>-`, `|`) and indented continuation lines.
fn parse_front_matter(raw: &str) -> (Option<String>, Option<String>) {
    let mut lines = raw.lines();
    if lines.next().map(str::trim) != Some("---") {
        return (None, None);
    }

    let mut name = None;
    let mut description = None;
    let mut current: Option<(&str, String)> = None;

    let mut flush = |cur: &mut Option<(&str, String)>| {
        if let Some((key, val)) = cur.take() {
            let val = clean_value(&val);
            match key {
                "name" if !val.is_empty() => name = Some(val),
                "description" if !val.is_empty() => description = Some(val),
                _ => {}
            }
        }
    };

    for line in lines {
        if line.trim() == "---" {
            break;
        }
        let is_continuation = line.starts_with(' ') || line.starts_with('\t');
        if is_continuation {
            if let Some((_, val)) = current.as_mut() {
                val.push(' ');
                val.push_str(line.trim());
            }
            continue;
        }
        flush(&mut current);
        if let Some((key, val)) = line.split_once(':') {
            let key = key.trim();
            if key == "name" || key == "description" {
                let key: &str = if key == "name" { "name" } else { "description" };
                let val = val.trim();
                let val = if matches!(val, ">" | ">-" | "|" | "|-") {
                    ""
                } else {
                    val
                };
                current = Some((key, val.to_string()));
            }
        }
    }
    flush(&mut current);

    (name, description)
}

fn clean_value(val: &str) -> String {
    let t = val.trim();
    let t = t
        .strip_prefix('"')
        .and_then(|s| s.strip_suffix('"'))
        .or_else(|| t.strip_prefix('\'').and_then(|s| s.strip_suffix('\'')))
        .unwrap_or(t);
    t.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use super::parse_front_matter;

    #[test]
    fn reads_plain_and_folded_values() {
        let raw = "---\nname: my-skill\ndescription: >-\n  Does a thing\n  well.\n---\n# Body";
        let (n, d) = parse_front_matter(raw);
        assert_eq!(n.as_deref(), Some("my-skill"));
        assert_eq!(d.as_deref(), Some("Does a thing well."));
    }

    #[test]
    fn handles_quotes_and_missing_front_matter() {
        let (n, d) = parse_front_matter("---\nname: \"x\"\ndescription: 'y: z'\n---");
        assert_eq!((n.as_deref(), d.as_deref()), (Some("x"), Some("y: z")));
        assert_eq!(parse_front_matter("# no front matter"), (None, None));
    }
}
