import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { DiagnosticFamily } from '../../../generated/prisma/enums';
import { EMAIL_MAX, NAME_MAX } from '../../users/dto/limits';
import { NormalizeText, Trim } from '../../users/dto/normalize-text';

/**
 * Largo máximo de cada parámetro UTM. Los UTM son texto libre del formulario
 * público: se normalizan (sin saltos de línea ni espacios repetidos) para que no
 * agreguen líneas al texto plano de los avisos al equipo.
 */
export const UTM_MAX = 200;

/** Largos máximos del resto del formulario del sitio (2026-11-28). */
export const COUNTRY_MAX = 100;
export const PROJECT_NAME_MAX = 200;
export const PROJECT_ROLE_MAX = 120;
export const LINKS_MAX = 1000;

/**
 * Versión del texto de la casilla de novedades del sitio, que se guarda con
 * el consentimiento: "Quiero recibir novedades de Music Finance Pro por email
 * y WhatsApp (opcional)." Si cambia el texto, cambia la versión.
 */
export const MARKETING_CONSENT_VERSION = '2026-11-28';

/**
 * Dígitos, espacios, guiones, paréntesis y un `+` inicial opcional, entre
 * 7 y 20 caracteres. Validación de forma, no de número real — el formato
 * internacional varía demasiado como para algo más estricto sin una
 * librería dedicada.
 */
export const PHONE_REGEX = /^\+?[0-9\s\-()]{7,20}$/;

/**
 * Payload del formulario de precalificación de `score-sitio`. Es un
 * contrato con otro repo (ver `docs/contrato-precalificacion.md`):
 * cambiar campos, tipos o límites se coordina con José antes de mergear.
 */
export class CreateLeadDto {
  @ApiProperty({ minLength: 2, maxLength: NAME_MAX, example: 'Ana Pérez' })
  @NormalizeText()
  @IsString()
  @MinLength(2)
  @MaxLength(NAME_MAX)
  name!: string;

  @ApiProperty({ maxLength: EMAIL_MAX, example: 'ana@example.com' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(EMAIL_MAX)
  email!: string;

  @ApiPropertyOptional({ example: '+52 55 1234 5678' })
  @IsOptional()
  @Trim()
  @Matches(PHONE_REGEX, { message: 'phone must be a valid phone number' })
  phone?: string;

  @ApiProperty({ enum: DiagnosticFamily, enumName: 'DiagnosticFamily' })
  @IsEnum(DiagnosticFamily)
  family!: DiagnosticFamily;

  @ApiPropertyOptional({ maxLength: UTM_MAX, example: 'instagram' })
  @IsOptional()
  @NormalizeText()
  @IsString()
  @MaxLength(UTM_MAX)
  utmSource?: string;

  @ApiPropertyOptional({ maxLength: UTM_MAX, example: 'social' })
  @IsOptional()
  @NormalizeText()
  @IsString()
  @MaxLength(UTM_MAX)
  utmMedium?: string;

  @ApiPropertyOptional({ maxLength: UTM_MAX, example: 'lanzamiento-2026' })
  @IsOptional()
  @NormalizeText()
  @IsString()
  @MaxLength(UTM_MAX)
  utmCampaign?: string;

  @ApiPropertyOptional({ maxLength: COUNTRY_MAX, example: 'Colombia' })
  @IsOptional()
  @NormalizeText()
  @IsString()
  @MaxLength(COUNTRY_MAX)
  country?: string;

  /** Nombre del proyecto, empresa, catálogo o evento. */
  @ApiPropertyOptional({ maxLength: PROJECT_NAME_MAX, example: 'Banda Sur' })
  @IsOptional()
  @NormalizeText()
  @IsString()
  @MaxLength(PROJECT_NAME_MAX)
  projectName?: string;

  @ApiPropertyOptional({ maxLength: PROJECT_ROLE_MAX, example: 'Manager' })
  @IsOptional()
  @NormalizeText()
  @IsString()
  @MaxLength(PROJECT_ROLE_MAX)
  projectRole?: string;

  /** Enlaces del proyecto (Spotify, YouTube, web), como texto libre. */
  @ApiPropertyOptional({
    maxLength: LINKS_MAX,
    example: 'https://open.spotify.com/artist/x',
  })
  @IsOptional()
  @NormalizeText()
  @IsString()
  @MaxLength(LINKS_MAX)
  links?: string;

  /** Aceptó recibir novedades por email y WhatsApp (casilla opcional). */
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  marketingConsent?: boolean;
}
