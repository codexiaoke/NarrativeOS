import { StatusBadge, type StatusTone } from '@narrativeos/ui';

export interface AppLayoutStatus {
  readonly detail: string;
  readonly label: string;
  readonly tone: StatusTone;
}

export interface AppLayoutProps {
  readonly systemStatus: AppLayoutStatus;
}

const navigationSections = [
  {
    items: [
      { icon: '⌂', id: 'overview', label: '项目总览' },
      { icon: '≡', id: 'story', label: '故事与剧本' },
      { icon: '▦', id: 'storyboard', label: '分镜工作台' },
      { icon: '◎', id: 'world', label: '角色与世界观' },
    ],
    label: '创作',
  },
  {
    items: [
      { icon: '◇', id: 'assets', label: '素材库' },
      { icon: '✦', id: 'generation', label: '生成中心' },
      { icon: '⑂', id: 'versions', label: '版本与实验' },
    ],
    label: '制作',
  },
] as const;

const workspaceModules = [
  {
    description: '管理故事大纲、分集节拍与剧本版本。',
    icon: '≡',
    label: '故事与剧本',
    meta: '尚未建立',
  },
  {
    description: '组织镜头、提示词、画面与连续性。',
    icon: '▦',
    label: '分镜工作台',
    meta: '0 个镜头',
  },
  {
    description: '跟踪生成任务、资源消耗与结果审核。',
    icon: '✦',
    label: '生成中心',
    meta: '队列空闲',
  },
] as const;

export function AppLayout({ systemStatus }: AppLayoutProps) {
  return (
    <div className="app-layout">
      <header className="app-bar">
        <a className="wordmark" href="#workspace-content" aria-label="NarrativeOS 项目总览">
          <span className="wordmark__mark" aria-hidden="true">
            N
          </span>
          <span className="wordmark__name">NarrativeOS</span>
        </a>

        <nav className="breadcrumbs" aria-label="当前位置">
          <span>工作空间</span>
          <span aria-hidden="true">/</span>
          <strong>项目总览</strong>
        </nav>

        <button className="command-search" type="button" aria-label="打开全局搜索">
          <span className="command-search__icon" aria-hidden="true">
            ⌕
          </span>
          <span>搜索素材、镜头或命令</span>
          <kbd>⌘ K</kbd>
        </button>

        <div className="app-bar__actions">
          <StatusBadge tone={systemStatus.tone}>{systemStatus.label}</StatusBadge>
          <button className="icon-button" type="button" aria-label="通知">
            ◌
          </button>
          <button className="avatar-button" type="button" aria-label="打开用户菜单">
            K
          </button>
        </div>
      </header>

      <div className="desktop-shell">
        <aside className="sidebar" aria-label="项目导航">
          <button className="project-switcher" type="button" aria-label="切换项目">
            <span className="project-switcher__cover" aria-hidden="true">
              新
            </span>
            <span className="project-switcher__copy">
              <strong>未命名项目</strong>
              <span>本地工作空间</span>
            </span>
            <span className="project-switcher__chevron" aria-hidden="true">
              ⌄
            </span>
          </button>

          <nav className="primary-nav" aria-label="主要导航">
            {navigationSections.map((section) => (
              <section className="nav-section" key={section.label} aria-label={section.label}>
                <p className="nav-section__label">{section.label}</p>
                {section.items.map((item) => {
                  const isActive = item.id === 'overview';

                  return (
                    <button
                      className={`nav-item${isActive ? ' is-active' : ''}`}
                      aria-current={isActive ? 'page' : undefined}
                      key={item.id}
                      type="button"
                    >
                      <span className="nav-item__icon" aria-hidden="true">
                        {item.icon}
                      </span>
                      <span>{item.label}</span>
                      {isActive ? (
                        <span className="nav-item__indicator" aria-hidden="true" />
                      ) : null}
                    </button>
                  );
                })}
              </section>
            ))}
          </nav>

          <div className="sidebar__footer" aria-live="polite">
            <div className={`kernel-status kernel-status--${systemStatus.tone}`}>
              <span className="kernel-status__signal" aria-hidden="true" />
              <span>
                <strong>{systemStatus.label}</strong>
                <small>{systemStatus.detail}</small>
              </span>
            </div>
            <button className="sidebar-settings" type="button">
              <span aria-hidden="true">⚙</span>
              <span>设置</span>
            </button>
          </div>
        </aside>

        <section className="workspace-shell" aria-label="项目工作区">
          <header className="workspace-toolbar">
            <div className="workspace-title">
              <p className="eyebrow">PROJECT WORKSPACE</p>
              <div className="workspace-title__row">
                <h1>项目总览</h1>
                <span className="workspace-state">未保存草稿</span>
              </div>
              <p>统一管理故事、角色、分镜、素材与生成任务。</p>
            </div>

            <div className="workspace-actions">
              <button className="secondary-button" type="button">
                导入剧本
              </button>
              <button className="primary-button" type="button">
                <span aria-hidden="true">+</span>
                新建项目
              </button>
              <button
                className="icon-button icon-button--bordered"
                type="button"
                aria-label="更多操作"
              >
                •••
              </button>
            </div>
          </header>

          <div className="workspace-grid">
            <main id="workspace-content" className="workspace-content" tabIndex={-1}>
              <section className="welcome-panel" aria-labelledby="welcome-title">
                <div className="welcome-panel__copy">
                  <span className="section-kicker">NARRATIVE WORKSPACE</span>
                  <h2 id="welcome-title">从一个清晰的想法开始。</h2>
                  <p>
                    建立项目后，NarrativeOS 会把剧本开发、视觉设计与 AI
                    生成流程组织在同一个本地工作空间中。
                  </p>
                  <div className="welcome-panel__actions">
                    <button className="primary-button" type="button">
                      创建第一个项目
                    </button>
                    <button className="text-button" type="button">
                      了解工作流 <span aria-hidden="true">→</span>
                    </button>
                  </div>
                </div>
                <div className="welcome-visual" aria-hidden="true">
                  <span className="welcome-visual__grid" />
                  <span className="welcome-visual__node welcome-visual__node--story">故事</span>
                  <span className="welcome-visual__node welcome-visual__node--shot">分镜</span>
                  <span className="welcome-visual__node welcome-visual__node--asset">素材</span>
                  <span className="welcome-visual__node welcome-visual__node--output">成片</span>
                  <span className="welcome-visual__line welcome-visual__line--one" />
                  <span className="welcome-visual__line welcome-visual__line--two" />
                  <span className="welcome-visual__line welcome-visual__line--three" />
                </div>
              </section>

              <section className="workspace-modules" aria-labelledby="modules-title">
                <div className="section-heading">
                  <div>
                    <p className="section-kicker">CORE WORKFLOW</p>
                    <h2 id="modules-title">核心工作区</h2>
                  </div>
                  <span>将随项目内容自动更新</span>
                </div>
                <div className="module-grid">
                  {workspaceModules.map((module) => (
                    <article className="module-card" key={module.label}>
                      <div className="module-card__topline">
                        <span className="module-card__icon" aria-hidden="true">
                          {module.icon}
                        </span>
                        <span className="module-card__meta">{module.meta}</span>
                      </div>
                      <h3>{module.label}</h3>
                      <p>{module.description}</p>
                      <button type="button" aria-label={`打开${module.label}`}>
                        打开工作区 <span aria-hidden="true">↗</span>
                      </button>
                    </article>
                  ))}
                </div>
              </section>
            </main>

            <aside className="inspector" aria-label="项目检查器">
              <header className="inspector__header">
                <div>
                  <p className="section-kicker">INSPECTOR</p>
                  <h2>项目概览</h2>
                </div>
                <button className="icon-button" type="button" aria-label="收起项目检查器">
                  〉
                </button>
              </header>

              <section className="inspector-section" aria-labelledby="project-stats-title">
                <h3 id="project-stats-title">内容统计</h3>
                <dl className="project-stats">
                  <div>
                    <dt>分集</dt>
                    <dd>0</dd>
                  </div>
                  <div>
                    <dt>镜头</dt>
                    <dd>0</dd>
                  </div>
                  <div>
                    <dt>素材</dt>
                    <dd>0</dd>
                  </div>
                </dl>
              </section>

              <section className="inspector-section" aria-labelledby="project-settings-title">
                <h3 id="project-settings-title">项目设置</h3>
                <dl className="project-properties">
                  <div>
                    <dt>内容类型</dt>
                    <dd>未设置</dd>
                  </div>
                  <div>
                    <dt>默认画幅</dt>
                    <dd>16:9</dd>
                  </div>
                  <div>
                    <dt>存储位置</dt>
                    <dd>本地</dd>
                  </div>
                </dl>
              </section>

              <section
                className="inspector-section inspector-section--activity"
                aria-labelledby="activity-title"
              >
                <h3 id="activity-title">最近活动</h3>
                <div className="activity-empty">
                  <span aria-hidden="true">◌</span>
                  <p>项目活动将显示在这里。</p>
                </div>
              </section>
            </aside>
          </div>

          <footer className="task-dock" aria-label="生成队列">
            <div className="task-dock__title">
              <span className="task-dock__icon" aria-hidden="true">
                ✦
              </span>
              <span>
                <strong>生成队列</strong>
                <small>当前没有运行中的任务</small>
              </span>
            </div>
            <div className="task-dock__summary">
              <span>
                <strong>0</strong> 运行中
              </span>
              <span>
                <strong>0</strong> 等待中
              </span>
              <button type="button">打开任务中心</button>
            </div>
          </footer>
        </section>
      </div>
    </div>
  );
}
