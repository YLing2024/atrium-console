/**
 * 离线状态页：仅在 fetch 因网络不可达（区别于 HTTP 4xx/5xx）时渲染。
 * 背景光斑 + 居中圆角卡片，文案克制；样式见 login.css 的 .offline-* 与 .btn-primary。
 * 无 props；点击刷新按钮重载当前页面。
 */
export default function OfflineNotice() {
  return (
    <div className="offline-wrap">
      <div className="offline-card">
        <span className="offline-mark" aria-hidden="true" />
        <h1 className="offline-title">当前离线</h1>
        <p className="offline-text">网络恢复后刷新即可继续。</p>
        <button className="btn-primary" type="button" onClick={() => window.location.reload()}>
          刷新
        </button>
      </div>
    </div>
  );
}
