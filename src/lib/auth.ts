import NextAuth from "next-auth";
import Google from "next-auth/providers/google";

export const { handlers, auth, signIn, signOut } = NextAuth({
  // No database adapter: the users/accounts tables were never created in production, and a
  // JWT session needs none (the Google id is the user id; guest pages are found by email).
  session: { strategy: "jwt" },
  // a login that fails lands on our own page, with a way on, not on the library's "Server error"
  pages: { signIn: "/mine", error: "/mine" },
  providers: [
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    }),
  ],
  callbacks: {
    // only Google accounts with a verified email (it's what links them to their stickers)
    async signIn({ account, profile }) {
      if (account?.provider === "google") return profile?.email_verified === true;
      return true;
    },
    async jwt({ token, user }) {
      // On first sign-in, persist the DB user id into the JWT
      if (user?.id) {
        token.sub = user.id;
      }
      return token;
    },
    async session({ session, token }) {
      if (token.sub) {
        session.user.id = token.sub;
      }
      return session;
    },
  },
});
