import { describe, expect, it } from 'vitest';

import { plainAddress } from '../src/domain/plainAddress';

describe('plain addresses in the iPhone Itinerary (owner, Jan 2, 2027)', () => {
  it.each([
    ['10-12 Lê Lợi, Quận 1, Hồ Chí Minh 70000, Vietnam', '10-12 Le Loi, District 1, Ho Chi Minh City'],
    ['5 Lý Tự Trọng, Bến Thành, Hồ Chí Minh 700000, Việt Nam', '5 Ly Tu Trong, Ben Thanh, Ho Chi Minh City'],
    ['01 Công trường Công xã Paris, Quận 1, Hồ Chí Minh 70000, Vietnam', '01 Paris Commune Square, District 1, Ho Chi Minh City'],
    ['20-22 Đ. Calmette, Bến Thành, Hồ Chí Minh, Vietnam', '20-22 Calmette St, Ben Thanh, Ho Chi Minh City'],
    ['86 Lê Thánh Tôn, Sài Gòn, Hồ Chí Minh 700000, Vietnam', '86 Le Thanh Ton, Saigon, Ho Chi Minh City'],
    ['Chợ Bến Thành, Lê Lai, Bến Thành, Hồ Chí Minh, Vietnam', 'Ben Thanh Market, Le Lai, Ben Thanh, Ho Chi Minh City'],
    ['7 Tràng Tiền, Phường, Ba Đình, Hà Nội 100000, Vietnam', '7 Trang Tien, Ba Dinh, Hanoi'],
    ['22/2 Ấp An Bình, Long Hồ, Vĩnh Long, Vietnam', '22/2 An Binh Hamlet, Long Ho, Vinh Long'],
    ['Số 5 Ngõ 12, Phường Phương Mai, Quận Đống Đa, Thành phố Hà Nội, Vietnam', '5 Lane 12, Phuong Mai Ward, Dong Da District, Hanoi City'],
    ['Thành phố Hồ Chí Minh, Việt Nam', 'Ho Chi Minh City'],
    ['Xuan Hoa, Ho Chi Minh City, Ho Chi Minh, Vietnam', 'Xuan Hoa, Ho Chi Minh City'],
  ])('%s', (from, to) => expect(plainAddress(from)).toBe(to));

  it('reads accents typed as separate marks', () => {
    expect(plainAddress('Quận 1, Hồ Chí Minh, Vietnam'.normalize('NFD'))).toBe('District 1, Ho Chi Minh City');
  });

  it('leaves other countries whole, without the character after a house number', () => {
    expect(plainAddress('1 Beach Rd, Singapore 189673')).toBe('1 Beach Rd, Singapore 189673');
    expect(plainAddress('No. 7號, Section 5, Xinyi Rd, Taipei City, Taiwan 110')).toBe('No. 7, Section 5, Xinyi Rd, Taipei City, Taiwan 110');
    expect(plainAddress('台北市中正區')).toBe('台北市中正區');
  });

  it('is empty without an address, and keeps a country alone', () => {
    expect(plainAddress(null)).toBe('');
    expect(plainAddress('Việt Nam')).toBe('Viet Nam');
  });
});
