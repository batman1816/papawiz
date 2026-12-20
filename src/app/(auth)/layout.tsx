export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 justify-center px-5 py-14 sm:py-20">
      <div className="w-full max-w-[400px]">{children}</div>
    </div>
  );
}
