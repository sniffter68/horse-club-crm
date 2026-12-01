import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Inject,
  UnauthorizedException,
} from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma, Role } from '@prisma/client';
import { compare, hash } from 'bcrypt';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AUTH_OPTIONS, BCRYPT_ROUNDS } from './auth.config';
import type { AuthOptions } from './auth.config';
import type { AccessTokenResponse, AuthUser, JwtPayload } from './auth.types';
import type { LoginDto } from './dto/login.dto';
import type { RegisterDto } from './dto/register.dto';
import { demoAccounts, requireDemo, type DemoRole } from '../demo/demo.config';

@Injectable()
export class AuthService implements OnModuleInit {
  private dummyHash!: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    @Inject(AUTH_OPTIONS) private readonly options: AuthOptions,
  ) {}

  async onModuleInit(): Promise<void> {
    this.dummyHash = await hash(randomBytes(32).toString('hex'), BCRYPT_ROUNDS);
  }

  async validateUser(email: string, password: string): Promise<AuthUser & { authVersion: string }> {
    if (Buffer.byteLength(password, 'utf8') > 72) {
      throw new UnauthorizedException('Неверный email или пароль');
    }
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, role: true, passwordHash: true, crmAccess: true, tokenVersion: true },
    });
    // Perform bcrypt work for unknown emails as well.
    const valid = await compare(password, user?.passwordHash ?? this.dummyHash);
    if (!user || user.crmAccess === false || !valid) {
      throw new UnauthorizedException('Неверный email или пароль');
    }
    return { id: user.id, email: user.email, role: user.role, authVersion: String(user.tokenVersion) };
  }

  async login(dto: LoginDto): Promise<AccessTokenResponse> {
    const { authVersion, ...user } = await this.validateUser(dto.email, dto.password);
    const payload: JwtPayload = { sub: user.id, email: user.email, role: user.role, authVersion };
    return { access_token: await this.jwt.signAsync(payload), user };
  }

  async loginDemo(role: DemoRole): Promise<AccessTokenResponse> {
    requireDemo();
    const account = demoAccounts[role];
    const user = await this.prisma.user.findUnique({ where: { id: account.id },
      select: { id: true, email: true, role: true, crmAccess: true, tokenVersion: true } });
    if (!user || !user.crmAccess || user.email !== account.email || user.role !== account.role) {
      throw new UnauthorizedException('Демо-аккаунт недоступен');
    }
    return { access_token: await this.jwt.signAsync({ sub: user.id, email: user.email, role: user.role,
      authVersion: String(user.tokenVersion) }), user: { id: user.id, email: user.email, role: user.role } };
  }

  async logout(user: AuthUser): Promise<{ success: true }> {
    // Revoke every previously issued token for this account, including stolen copies.
    await this.prisma.user.update({ where: { id: user.id }, data: { tokenVersion: { increment: 1 } } });
    return { success: true };
  }

  async createRefreshToken(accessToken: string): Promise<string> {
    const { sub, email, role, authVersion } = await this.jwt.verifyAsync<JwtPayload>(accessToken);
    // An explicit logout/password/role change revokes this credential via tokenVersion.
    // Use a dedicated JWT service to avoid inheriting the access token expiry.
    return new JwtService().signAsync({ sub, email, role, authVersion, tokenType: 'refresh' }, {
      secret: this.options.secret, algorithm: 'HS256',
    });
  }

  async refresh(token: string | null): Promise<AccessTokenResponse> {
    if (!token) throw new UnauthorizedException('Сессия недоступна. Войдите снова');
    let payload: JwtPayload & { tokenType?: string };
    try { payload = await this.jwt.verifyAsync(token, { algorithms: ['HS256'] }); }
    catch { throw new UnauthorizedException('Недействительная сессия. Войдите снова'); }
    if (payload.tokenType !== 'refresh' || typeof payload.sub !== 'string' || !payload.authVersion) {
      throw new UnauthorizedException('Недействительная сессия. Войдите снова');
    }
    const user = await this.prisma.user.findUnique({ where: { id: payload.sub },
      select: { id: true, email: true, role: true, crmAccess: true, tokenVersion: true } });
    if (!user || user.crmAccess === false || String(user.tokenVersion) !== payload.authVersion || user.role !== payload.role) {
      throw new UnauthorizedException('Сессия отозвана. Войдите снова');
    }
    return { access_token: await this.jwt.signAsync({ sub: user.id, email: user.email,
      role: user.role, authVersion: String(user.tokenVersion) }),
      user: { id: user.id, email: user.email, role: user.role } };
  }

  async register(dto: RegisterDto): Promise<AuthUser> {
    if (Buffer.byteLength(dto.password, 'utf8') > 72) {
      throw new BadRequestException('Пароль не должен превышать 72 байта UTF-8');
    }
    if (dto.role === Role.OWNER) throw new ForbiddenException('Роль владельца назначается при развёртывании');
    const passwordHash = await hash(dto.password, BCRYPT_ROUNDS);
    try {
      return await this.prisma.user.create({
        data: { email: dto.email, passwordHash, role: dto.role },
        select: { id: true, email: true, role: true },
      });
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Пользователь с таким email уже существует');
      }
      throw error;
    }
  }
}
