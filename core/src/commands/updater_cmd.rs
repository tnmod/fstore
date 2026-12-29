use std::collections::HashSet;
use std::time::Duration;

use semver::Version;
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use url::Url;

use crate::commands::AppState;
use crate::db::{max_semver_str, APP_MIN_ROLLBACK_VERSION};

pub const GITHUB_REPO_OWNER: &str = "tnmod";
pub const GITHUB_REPO_NAME: &str = "fstore";
pub const GITHUB_RELEASES_API_URL: &str =
    "https://api.github.com/repos/tnmod/fstore/releases?per_page=25";
pub const ALLOWED_MANIFEST_PREFIX: &str =
    "https://github.com/tnmod/fstore/releases/download/";

#[derive(Debug, Clone, Deserialize)]
pub struct GitHubAssetDto {
    pub name: String,
    pub browser_download_url: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct GitHubReleaseDto {
    pub tag_name: String,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub body: Option<String>,
    #[serde(default)]
    pub published_at: Option<String>,
    #[serde(default)]
    pub draft: bool,
    #[serde(default)]
    pub prerelease: bool,
    #[serde(default)]
    pub assets: Vec<GitHubAssetDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppReleaseItem {
    pub tag_name: String,
    pub version: String,
    pub name: String,
    pub body: String,
    pub published_at: Option<String>,
    pub manifest_url: String,
    pub is_latest: bool,
    pub is_current: bool,
    /// One of: "current" | "update" | "select" | "downgrade"
    pub action: String,
    pub can_install: bool,
    pub blocked_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseListResponse {
    pub current_version: String,
    pub latest_version: Option<String>,
    pub has_update: bool,
    pub rollback_floor_version: String,
    pub releases: Vec<AppReleaseItem>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "event", rename_all = "camelCase")]
pub enum UpdaterDownloadEvent {
    Started {
        #[serde(rename = "contentLength")]
        content_length: Option<u64>,
    },
    Progress {
        #[serde(rename = "chunkLength")]
        chunk_length: usize,
        #[serde(rename = "downloadedBytes")]
        downloaded_bytes: u64,
        #[serde(rename = "totalBytes")]
        total_bytes: Option<u64>,
    },
    Finished,
}

pub fn validate_manifest_url(raw: &str) -> Result<Url, String> {
    let parsed = Url::parse(raw.trim())
        .map_err(|_| "Đường dẫn gói cập nhật không hợp lệ.".to_string())?;

    if parsed.scheme() != "https" {
        return Err("Đường dẫn gói cập nhật bắt buộc phải dùng HTTPS.".to_string());
    }
    if parsed.host_str() != Some("github.com") {
        return Err("Nguồn gói cập nhật không thuộc GitHub chính thức.".to_string());
    }

    let path = parsed.path();
    let expected_prefix = format!("/{}/{}/releases/download/", GITHUB_REPO_OWNER, GITHUB_REPO_NAME);
    if !path.starts_with(&expected_prefix) || !path.ends_with("/latest.json") {
        return Err("Đường dẫn manifest cập nhật không khớp kho phát hành của ứng dụng.".to_string());
    }
    if path.contains("..") {
        return Err("Đường dẫn gói cập nhật không an toàn.".to_string());
    }

    Ok(parsed)
}

pub fn classify_releases(
    raw_releases: Vec<GitHubReleaseDto>,
    current_version: &Version,
    rollback_floor: &Version,
) -> ReleaseListResponse {
    let mut parsed_items: Vec<(Version, GitHubReleaseDto, String)> = Vec::new();
    let mut seen_versions: HashSet<Version> = HashSet::new();

    for rel in raw_releases {
        if rel.draft || rel.prerelease {
            continue;
        }
        let manifest_asset = rel
            .assets
            .iter()
            .find(|a| a.name.eq_ignore_ascii_case("latest.json"));
        let Some(asset) = manifest_asset else {
            continue;
        };
        if validate_manifest_url(&asset.browser_download_url).is_err() {
            continue;
        }
        let ver_str = rel.tag_name.trim().trim_start_matches('v');
        let Ok(ver) = Version::parse(ver_str) else {
            continue;
        };
        if !seen_versions.insert(ver.clone()) {
            continue;
        }
        let manifest_url = asset.browser_download_url.clone();
        parsed_items.push((ver, rel, manifest_url));
    }

    // Sort descending by semver (newest first)
    parsed_items.sort_by(|a, b| b.0.cmp(&a.0));

    let latest_ver = parsed_items.first().map(|(v, _, _)| v.clone());
    let has_update = latest_ver
        .as_ref()
        .map(|lv| lv > current_version)
        .unwrap_or(false);

    let releases: Vec<AppReleaseItem> = parsed_items
        .into_iter()
        .enumerate()
        .map(|(idx, (ver, rel, manifest_url))| {
            let is_latest = idx == 0;
            let is_current = &ver == current_version;
            let (action, can_install, blocked_reason) = if is_current {
                ("current".to_string(), false, None)
            } else if &ver > current_version {
                if is_latest {
                    ("update".to_string(), true, None)
                } else {
                    ("select".to_string(), true, None)
                }
            } else if &ver < rollback_floor {
                (
                    "downgrade".to_string(),
                    false,
                    Some(format!(
                        "Không thể hạ cấp thấp hơn v{} vì dữ liệu đã thay đổi cấu trúc.",
                        rollback_floor
                    )),
                )
            } else {
                ("downgrade".to_string(), true, None)
            };

            let display_name = rel
                .name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToOwned::to_owned)
                .unwrap_or_else(|| format!("fstore v{}", ver));

            AppReleaseItem {
                tag_name: rel.tag_name,
                version: ver.to_string(),
                name: display_name,
                body: rel.body.unwrap_or_default(),
                published_at: rel.published_at,
                manifest_url,
                is_latest,
                is_current,
                action,
                can_install,
                blocked_reason,
            }
        })
        .collect();

    ReleaseListResponse {
        current_version: current_version.to_string(),
        latest_version: latest_ver.map(|v| v.to_string()),
        has_update,
        rollback_floor_version: rollback_floor.to_string(),
        releases,
    }
}

#[allow(deprecated)]
fn ensure_rustls_provider() {
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
}

fn resolve_rollback_floor(state: &AppState) -> Version {
    let raw_floor = state
        .db
        .get_min_compatible_version()
        .unwrap_or_else(|_| APP_MIN_ROLLBACK_VERSION.to_string());
    let effective = max_semver_str(&raw_floor, APP_MIN_ROLLBACK_VERSION);
    Version::parse(effective.trim().trim_start_matches('v'))
        .unwrap_or_else(|_| Version::parse(APP_MIN_ROLLBACK_VERSION).expect("valid semver constant"))
}

#[tauri::command]
pub async fn list_app_releases(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<ReleaseListResponse, String> {
    ensure_rustls_provider();

    let client = reqwest::Client::builder()
        .user_agent("fstore-updater")
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|_| "Không thể khởi tạo kết nối mạng để kiểm tra phiên bản.".to_string())?;

    let resp = client
        .get(GITHUB_RELEASES_API_URL)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|_| {
            "Không thể kết nối máy chủ cập nhật. Vui lòng kiểm tra mạng và thử lại.".to_string()
        })?;

    let status = resp.status();
    if status == reqwest::StatusCode::FORBIDDEN || status == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return Err(
            "Máy chủ GitHub đang giới hạn số lượt truy cập. Vui lòng thử lại sau ít phút."
                .to_string(),
        );
    }
    if !status.is_success() {
        return Err(format!(
            "Không thể tải danh sách phiên bản (mã lỗi {}). Vui lòng thử lại sau.",
            status.as_u16()
        ));
    }

    let raw_releases: Vec<GitHubReleaseDto> = resp
        .json()
        .await
        .map_err(|_| "Dữ liệu danh sách phiên bản không hợp lệ.".to_string())?;

    let current_ver = app.package_info().version.clone();
    let rollback_floor = resolve_rollback_floor(&state);

    Ok(classify_releases(raw_releases, &current_ver, &rollback_floor))
}

#[tauri::command]
pub async fn install_app_release(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    target_version: String,
    manifest_url: String,
    on_event: Channel<UpdaterDownloadEvent>,
) -> Result<(), String> {
    let parsed_url = validate_manifest_url(&manifest_url)?;

    let target_ver = Version::parse(target_version.trim().trim_start_matches('v'))
        .map_err(|_| "Số phiên bản đích không hợp lệ.".to_string())?;
    let current_ver = app.package_info().version.clone();

    if target_ver == current_ver {
        return Err("Bạn đang sử dụng phiên bản này rồi.".to_string());
    }
    if target_ver < current_ver {
        let rollback_floor = resolve_rollback_floor(&state);
        if target_ver < rollback_floor {
            return Err(format!(
                "Không thể hạ cấp thấp hơn v{} vì dữ liệu đã thay đổi cấu trúc.",
                rollback_floor
            ));
        }
    }

    // Automatic SQLite backup before switching versions
    state
        .db
        .create_backup(&format!("before_v{}", target_ver))
        .map_err(|e| format!("Không thể sao lưu dữ liệu trước khi đổi phiên bản: {}", e))?;

    #[cfg(desktop)]
    {
        use tauri_plugin_updater::UpdaterExt;

        let expected_ver = target_ver.clone();
        let updater = app
            .updater_builder()
            .endpoints(vec![parsed_url])
            .map_err(|e| format!("Không thể cấu hình nguồn cập nhật: {}", e))?
            .version_comparator(move |current, remote| {
                remote.version != current && remote.version == expected_ver
            })
            .build()
            .map_err(|e| format!("Không thể khởi tạo trình cập nhật: {}", e))?;

        let update = updater
            .check()
            .await
            .map_err(|_| {
                "Không thể tải thông tin phiên bản đã chọn. Vui lòng kiểm tra mạng và thử lại."
                    .to_string()
            })?
            .ok_or_else(|| {
                format!(
                    "Không tìm thấy gói cài đặt hợp lệ cho phiên bản v{}.",
                    target_ver
                )
            })?;

        let mut started = false;
        let mut downloaded_bytes: u64 = 0;
        let mut total_bytes: Option<u64> = None;

        let on_event_chunk = on_event.clone();
        let on_event_finish = on_event.clone();

        update
            .download_and_install(
                move |chunk_length, content_length| {
                    if !started {
                        started = true;
                        total_bytes = content_length.filter(|&len| len > 0);
                        let _ = on_event_chunk.send(UpdaterDownloadEvent::Started {
                            content_length: total_bytes,
                        });
                    }
                    downloaded_bytes = downloaded_bytes.saturating_add(chunk_length as u64);
                    let _ = on_event_chunk.send(UpdaterDownloadEvent::Progress {
                        chunk_length,
                        downloaded_bytes,
                        total_bytes,
                    });
                },
                move || {
                    let _ = on_event_finish.send(UpdaterDownloadEvent::Finished);
                },
            )
            .await
            .map_err(|_| {
                "Không thể tải hoặc cài đặt phiên bản đã chọn. Vui lòng kiểm tra mạng và thử lại."
                    .to_string()
            })?;

        return Ok(());
    }

    #[cfg(not(desktop))]
    {
        let _ = (on_event, parsed_url);
        Err("Tính năng cập nhật chỉ hỗ trợ trên ứng dụng máy tính Windows.".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk_release(tag: &str, draft: bool, prerelease: bool, has_manifest: bool) -> GitHubReleaseDto {
        let assets = if has_manifest {
            vec![GitHubAssetDto {
                name: "latest.json".to_string(),
                browser_download_url: format!("{}{}/latest.json", ALLOWED_MANIFEST_PREFIX, tag),
            }]
        } else {
            vec![]
        };
        GitHubReleaseDto {
            tag_name: tag.to_string(),
            name: Some(format!("fstore {}", tag)),
            body: Some(format!("Release notes for {}", tag)),
            published_at: Some("2026-12-30T00:00:00Z".to_string()),
            draft,
            prerelease,
            assets,
        }
    }

    #[test]
    fn test_classify_releases_actions_and_ordering() {
        let raw = vec![
            mk_release("v1.0.0", false, false, true),
            mk_release("v1.2.0", false, false, true),
            mk_release("v1.1.0", false, false, true),
            mk_release("v1.0.1", false, false, true),
            mk_release("v1.3.0", true, false, true),       // draft -> skipped
            mk_release("v1.4.0-beta.1", false, true, true), // prerelease -> skipped
            mk_release("v1.5.0", false, false, false),      // missing latest.json -> skipped
            mk_release("invalid-tag", false, false, true),  // unparseable -> skipped
            mk_release("v1.2.0", false, false, true),       // duplicate -> skipped
        ];

        let current = Version::parse("1.0.1").unwrap();
        let floor = Version::parse("1.0.0").unwrap();
        let res = classify_releases(raw, &current, &floor);

        assert_eq!(res.current_version, "1.0.1");
        assert_eq!(res.latest_version.as_deref(), Some("1.2.0"));
        assert!(res.has_update);
        assert_eq!(res.rollback_floor_version, "1.0.0");

        let versions: Vec<&str> = res.releases.iter().map(|r| r.version.as_str()).collect();
        assert_eq!(versions, vec!["1.2.0", "1.1.0", "1.0.1", "1.0.0"]);

        let actions: Vec<(&str, &str, bool)> = res
            .releases
            .iter()
            .map(|r| (r.version.as_str(), r.action.as_str(), r.can_install))
            .collect();
        assert_eq!(
            actions,
            vec![
                ("1.2.0", "update", true),
                ("1.1.0", "select", true),
                ("1.0.1", "current", false),
                ("1.0.0", "downgrade", true),
            ]
        );
        assert!(res.releases[0].is_latest);
        assert!(!res.releases[1].is_latest);
        assert!(res.releases[2].is_current);
    }

    #[test]
    fn test_classify_releases_blocks_downgrade_below_rollback_floor() {
        let raw = vec![
            mk_release("v2.0.1", false, false, true),
            mk_release("v2.0.0", false, false, true),
            mk_release("v1.5.0", false, false, true),
            mk_release("v1.0.0", false, false, true),
        ];

        let current = Version::parse("2.0.1").unwrap();
        let floor = Version::parse("2.0.0").unwrap();
        let res = classify_releases(raw, &current, &floor);

        assert!(!res.has_update);
        assert_eq!(res.latest_version.as_deref(), Some("2.0.1"));

        let r200 = res.releases.iter().find(|r| r.version == "2.0.0").unwrap();
        assert_eq!(r200.action, "downgrade");
        assert!(r200.can_install);
        assert!(r200.blocked_reason.is_none());

        let r150 = res.releases.iter().find(|r| r.version == "1.5.0").unwrap();
        assert_eq!(r150.action, "downgrade");
        assert!(!r150.can_install);
        assert!(r150
            .blocked_reason
            .as_deref()
            .unwrap_or("")
            .contains("v2.0.0"));

        let r100 = res.releases.iter().find(|r| r.version == "1.0.0").unwrap();
        assert!(!r100.can_install);
    }

    #[test]
    fn test_validate_manifest_url_accepts_github_release_and_rejects_others() {
        assert!(validate_manifest_url(
            "https://github.com/tnmod/fstore/releases/download/v1.0.0/latest.json"
        )
        .is_ok());

        // Reject http
        assert!(validate_manifest_url(
            "http://github.com/tnmod/fstore/releases/download/v1.0.0/latest.json"
        )
        .is_err());

        // Reject wrong host
        assert!(validate_manifest_url(
            "https://evil.com/tnmod/fstore/releases/download/v1.0.0/latest.json"
        )
        .is_err());

        // Reject wrong repo
        assert!(validate_manifest_url(
            "https://github.com/other/repo/releases/download/v1.0.0/latest.json"
        )
        .is_err());

        // Reject wrong filename
        assert!(validate_manifest_url(
            "https://github.com/tnmod/fstore/releases/download/v1.0.0/setup.exe"
        )
        .is_err());

        // Reject path traversal
        assert!(validate_manifest_url(
            "https://github.com/tnmod/fstore/releases/download/../evil/latest.json"
        )
        .is_err());
    }
}
