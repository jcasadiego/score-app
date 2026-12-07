"use client";

import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Avatar,
  Button,
  Dropdown,
  Grid,
  Layout,
  Menu,
  Typography,
  theme,
  type MenuProps,
} from "antd";
import { DownOutlined, LogoutOutlined, MenuOutlined } from "@ant-design/icons";
import { logoutAction } from "@/lib/auth/actions";
import { BRAND, ROLE_LABELS } from "@/lib/theme";

const { Header, Sider, Content } = Layout;

interface AppShellProps {
  user: { email: string; role: string };
  children: ReactNode;
}

/** Solo ordena lo que se ve: quien valida el permiso es la API. */
function menuItems(role: string) {
  return [
    { key: "/leads", label: <Link href="/leads">Leads</Link> },
    {
      key: "/diagnostics",
      label: <Link href="/diagnostics">Diagnósticos</Link>,
    },
    {
      key: "/reviews",
      label: <Link href="/reviews">Bandeja de revisión</Link>,
    },
    {
      key: "/questionnaire",
      label: <Link href="/questionnaire">Cuestionario</Link>,
    },
    {
      key: "/weights",
      label: <Link href="/weights">Pesos del motor</Link>,
    },
    ...(role === "ADMIN"
      ? [
          { key: "/payments", label: <Link href="/payments">Pagos</Link> },
          { key: "/users", label: <Link href="/users">Usuarios</Link> },
        ]
      : []),
  ];
}

export function AppShell({ user, children }: AppShellProps) {
  const pathname = usePathname();
  const { token } = theme.useToken();
  const screens = Grid.useBreakpoint();
  const [collapsed, setCollapsed] = useState(false);
  const [loggingOut, startLogout] = useTransition();

  const role = ROLE_LABELS[user.role] ?? user.role;
  const initial = Array.from(user.email)[0]?.toUpperCase() ?? "?";

  const accountItems: MenuProps["items"] = [
    {
      key: "identity",
      type: "group",
      label: (
        <div style={{ maxWidth: 260 }}>
          <Typography.Text
            strong
            style={{ display: "block", overflowWrap: "anywhere" }}
          >
            {user.email}
          </Typography.Text>
          <Typography.Text type="secondary">{role}</Typography.Text>
        </div>
      ),
    },
    { type: "divider" },
    {
      key: "logout",
      icon: <LogoutOutlined />,
      label: "Cerrar sesión",
      disabled: loggingOut,
      onClick: () => startLogout(() => logoutAction()),
    },
  ];

  return (
    <Layout style={{ minHeight: "100vh" }}>
      <Sider
        breakpoint="lg"
        collapsedWidth={0}
        collapsed={collapsed}
        onBreakpoint={setCollapsed}
        trigger={null}
      >
        <div
          style={{
            height: 64,
            paddingInline: 20,
            display: "flex",
            alignItems: "center",
            gap: 12,
            color: token.colorWhite,
            whiteSpace: "nowrap",
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- SVG estático de marca */}
          <img
            src="/brand/logo-negative.svg"
            alt="Music Finance"
            width={73}
            height={36}
            style={{ height: 36, width: "auto" }}
          />
          <span
            aria-hidden="true"
            style={{ width: 1, height: 24, background: BRAND.gray60 }}
          />
          <span
            className="brand-display"
            style={{
              fontSize: token.fontSize,
              fontWeight: 500,
              letterSpacing: "0.16em",
            }}
          >
            SCORE
          </span>
        </div>
        <Menu
          theme="dark"
          mode="inline"
          // El detalle (`/diagnostics/:id`) marca su sección.
          selectedKeys={[`/${pathname.split("/")[1] ?? ""}`]}
          items={menuItems(user.role)}
          onClick={() => {
            if (!screens.lg) setCollapsed(true);
          }}
        />
      </Sider>
      <Layout style={{ minWidth: 0 }}>
        <Header
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            borderBottom: `1px solid ${token.colorSplit}`,
          }}
        >
          {collapsed && (
            <Button
              type="text"
              icon={<MenuOutlined />}
              aria-label="Abrir menú"
              onClick={() => setCollapsed(false)}
            />
          )}
          <div style={{ flex: 1 }} />
          <Dropdown
            menu={{ items: accountItems }}
            trigger={["click"]}
            placement="bottomRight"
          >
            <Button
              type="text"
              aria-label="Cuenta"
              style={{ height: 40, paddingInline: 8, maxWidth: "100%" }}
            >
              <Avatar
                size="small"
                style={{ background: token.colorPrimary, flexShrink: 0 }}
              >
                {initial}
              </Avatar>
              {screens.md && (
                <Typography.Text ellipsis style={{ maxWidth: 220 }}>
                  {user.email}
                </Typography.Text>
              )}
              <DownOutlined style={{ fontSize: 10 }} />
            </Button>
          </Dropdown>
        </Header>
        <Content style={{ padding: 24, minWidth: 0 }}>{children}</Content>
      </Layout>
    </Layout>
  );
}
